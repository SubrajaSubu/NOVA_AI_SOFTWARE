"""Background job worker for the Software Factory.

Jobs are rows in factory_jobs. In development the worker runs as a thread inside the API (FACTORY_WORKER_MODE=thread).
Tests use "inline" (the job runs right after it is queued). For production you can run it separately:
    python -m app.factory.worker
"""
from __future__ import annotations

import logging
import threading
import time
import traceback
import uuid

from sqlalchemy import select, update
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.factory import pipeline, services
from app.factory.agents import RunContext
from app.factory.workflow import FAILURE_STAGE, JobKind
from app.models import FactoryJob, FactoryProject
from app.models.factory import utcnow

log = logging.getLogger("nova.factory.worker")

RUNNERS = {
    JobKind.ANALYSIS: lambda rc, p: pipeline.run_analysis(rc, p.get("feedback", "")),
    JobKind.ARCHITECTURE: lambda rc, p: pipeline.run_architecture(rc, p.get("feedback", "")),
    JobKind.PROTOTYPE: lambda rc, p: pipeline.run_prototype(rc),
    JobKind.PROTOTYPE_REVISION: lambda rc, p: pipeline.run_prototype(rc, p.get("feedback", "")),
    JobKind.DEVELOPMENT: lambda rc, p: pipeline.run_development(rc),
    JobKind.QA_EXECUTION: lambda rc, p: pipeline.run_qa(rc),
    JobKind.APPLY_FIX: lambda rc, p: pipeline.run_apply_fix(rc),
    JobKind.DELIVERY: lambda rc, p: pipeline.run_delivery(rc),
}


def _sessions(bind: Engine) -> sessionmaker:
    return sessionmaker(bind=bind, autoflush=False, expire_on_commit=False)


def enqueue(db: Session, project: FactoryProject, kind: str, payload: dict | None = None,
            user_id: uuid.UUID | None = None) -> FactoryJob:
    job = FactoryJob(project_id=project.id, kind=kind, payload=payload or {}, status="QUEUED",
                     correlation_id=uuid.uuid4().hex[:16], progress="Queued", requested_by=user_id)
    db.add(job)
    db.commit()
    services.audit(db, project, "job.queued", actor_id=user_id,
                   details={"kind": kind, "job_id": str(job.id), "correlation_id": job.correlation_id})
    if get_settings().resolved_worker_mode == "inline":
        run_job(job.id, _sessions(db.get_bind()))
        db.expire_all()
    return job


def active_job(db: Session, project_id: uuid.UUID) -> FactoryJob | None:
    return db.scalar(select(FactoryJob).where(FactoryJob.project_id == project_id,
                                              FactoryJob.status.in_(("QUEUED", "RUNNING")))
                     .order_by(FactoryJob.created_at.desc()).limit(1))


def _claim(db: Session) -> FactoryJob | None:
    job = db.scalar(select(FactoryJob).where(FactoryJob.status == "QUEUED").order_by(FactoryJob.created_at).limit(1))
    if job is None:
        return None
    claimed = db.execute(update(FactoryJob).where(FactoryJob.id == job.id, FactoryJob.status == "QUEUED")
                         .values(status="RUNNING", started_at=utcnow(), progress="Starting"))
    db.commit()
    if claimed.rowcount != 1:
        return None  # another worker took it
    db.refresh(job)
    return job


def run_job(job_id: uuid.UUID, sessions: sessionmaker) -> None:
    db = sessions()
    try:
        job = db.get(FactoryJob, job_id)
        if job.status == "QUEUED":
            job.status, job.started_at = "RUNNING", utcnow()
            db.commit()
        project = db.get(FactoryProject, job.project_id)
        rc = RunContext(db=db, project=project, job=job, correlation_id=job.correlation_id)
        services.audit(db, project, "job.started", details={"kind": job.kind, "job_id": str(job.id)})
        runner = RUNNERS.get(job.kind)
        if runner is None:
            raise ValueError(f"Unknown job kind {job.kind}")
        runner(rc, job.payload or {})
        job.status, job.finished_at, job.progress = "SUCCEEDED", utcnow(), "Done"
        db.commit()
        services.audit(db, project, "job.succeeded", details={"kind": job.kind, "job_id": str(job.id)})
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.error("Factory job %s failed:\n%s", job_id, traceback.format_exc())
        job = db.get(FactoryJob, job_id)
        project = db.get(FactoryProject, job.project_id)
        job.status, job.finished_at, job.progress = "FAILED", utcnow(), "Failed"
        job.error = f"{type(e).__name__}: {e}"[:4000]
        project.status = FAILURE_STAGE.get(job.kind, project.status)
        db.commit()
        services.audit(db, project, "job.failed", details={"kind": job.kind, "job_id": str(job.id), "error": job.error[:500]})
    finally:
        db.close()


def recover_interrupted(sessions: sessionmaker) -> None:
    """Jobs left RUNNING by a previous process can never finish: fail them so they can be retried."""
    db = sessions()
    try:
        for job in db.scalars(select(FactoryJob).where(FactoryJob.status == "RUNNING")):
            job.status, job.finished_at, job.progress = "FAILED", utcnow(), "Failed"
            job.error = "Interrupted by a server restart."
            project = db.get(FactoryProject, job.project_id)
            project.status = FAILURE_STAGE.get(job.kind, project.status)
        db.commit()
    except Exception:  # noqa: BLE001 - tables may not exist yet (run: python -m alembic upgrade head)
        log.warning("Factory worker: could not recover jobs (have migrations been applied?)")
        db.rollback()
    finally:
        db.close()


def loop(sessions: sessionmaker, stop: threading.Event | None = None) -> None:
    poll = get_settings().factory_worker_poll_seconds
    log.info("Factory worker started (poll %.1fs)", poll)
    while stop is None or not stop.is_set():
        db = sessions()
        try:
            job = _claim(db)
        except Exception:  # noqa: BLE001
            job = None
            time.sleep(5)
        finally:
            db.close()
        if job:
            run_job(job.id, sessions)
        else:
            time.sleep(poll)


def start_thread(bind: Engine) -> threading.Event:
    sessions = _sessions(bind)
    recover_interrupted(sessions)
    stop = threading.Event()
    threading.Thread(target=loop, args=(sessions, stop), name="nova-factory-worker", daemon=True).start()
    return stop


if __name__ == "__main__":
    from app.db.session import get_engine
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    s = _sessions(get_engine())
    recover_interrupted(s)
    loop(s)
