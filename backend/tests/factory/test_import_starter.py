"""The starter importer keeps hashes, is idempotent and never writes to the source."""
import hashlib
import sqlite3

from app.factory import services
from app.factory.import_starter import import_starter
from app.models import FactoryApproval, FactoryArtifact, FactoryProject

SCHEMA = """
CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, description TEXT, platforms TEXT, frontend TEXT, backend TEXT,
  database TEXT, erp TEXT, status TEXT, design_preferences TEXT, created_at TEXT);
CREATE TABLE artifacts (id INTEGER PRIMARY KEY, project_id INT, kind TEXT, version INT, content TEXT, sha256 TEXT, created_at TEXT);
CREATE TABLE approvals (id INTEGER PRIMARY KEY, project_id INT, stage TEXT, artifact_sha256 TEXT, decision TEXT,
  comment TEXT, decided_by TEXT, created_at TEXT);
CREATE TABLE agent_runs (id INTEGER PRIMARY KEY, project_id INT, job_id INT, agent TEXT, status TEXT, provider TEXT,
  model TEXT, summary TEXT, error TEXT, input_tokens INT, output_tokens INT, started_at TEXT, finished_at TEXT);
CREATE TABLE audit_events (id INTEGER PRIMARY KEY, project_id INT, correlation_id TEXT, actor TEXT, event TEXT,
  detail TEXT, created_at TEXT);
"""


def test_import_is_faithful_and_idempotent(fx, tmp_path):
    src = tmp_path / "starter"
    (src / "backend").mkdir(parents=True)
    con = sqlite3.connect(src / "backend" / "factory.db")
    con.executescript(SCHEMA)
    proto = '{"screens": []}'
    sha = hashlib.sha256(proto.encode()).hexdigest()
    con.execute("INSERT INTO projects VALUES (1,'Shop','d','[\"Web\"]','React','FastAPI','PG','None','DEVELOPMENT_APPROVAL','{}','2026-01-01T00:00:00')")
    con.execute("INSERT INTO artifacts VALUES (1,1,'PROTOTYPE',1,?,?,'2026-01-01T00:00:00')", (proto, sha))
    con.execute("INSERT INTO artifacts VALUES (2,1,'SRS_DRAFT',1,'x',?,'2026-01-01T00:00:00')", (hashlib.sha256(b"x").hexdigest(),))
    con.execute("INSERT INTO artifacts VALUES (3,1,'SRS_DRAFT',1,'y',?,'2026-01-01T00:00:00')", (hashlib.sha256(b"y").hexdigest(),))
    con.execute("INSERT INTO approvals VALUES (1,1,'PROTOTYPE',?,'APPROVE','ok','owner','2026-01-02T00:00:00')", (sha,))
    con.commit()
    con.close()
    before = (src / "backend" / "factory.db").read_bytes()

    db = fx.Session()
    import_starter(db, src, "importer@example.com")
    again = import_starter(db, src, "importer@example.com")
    assert again[0].startswith("skip")
    assert (src / "backend" / "factory.db").read_bytes() == before

    p = db.query(FactoryProject).one()
    assert p.status == "REQUIREMENTS"  # no SRS in the source project
    arts = db.query(FactoryArtifact).filter_by(project_id=p.id).all()
    assert sorted((a.kind, a.version) for a in arts) == [("LEGACY_SRS_DRAFT", 1), ("LEGACY_SRS_DRAFT", 2), ("PROTOTYPE", 1)]
    assert next(a for a in arts if a.kind == "PROTOTYPE").sha256 == sha
    ap = db.query(FactoryApproval).one()
    assert ap.artifact_kind == "PROTOTYPE" and "Imported" in ap.comment
    assert services.gate_approved(db, p.id, "PROTOTYPE")
    db.close()
