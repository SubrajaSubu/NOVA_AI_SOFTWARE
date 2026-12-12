import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.db.session import get_db
from app.main import create_app
from app.models import Base, Membership, Organization, User
from tests.conftest import make_token


@pytest.fixture()
def fx(tmp_path, monkeypatch):
    """App + file-backed SQLite (the inline worker opens its own sessions) + a temp workspace, offline provider."""
    monkeypatch.setenv("FACTORY_LLM_PROVIDER", "offline")
    monkeypatch.setenv("FACTORY_WORKSPACE_ROOT", str(tmp_path / "ws"))
    monkeypatch.setenv("FACTORY_EXECUTION_MODE", "disabled")
    monkeypatch.setenv("FACTORY_WORKER_MODE", "inline")
    get_settings.cache_clear()
    engine = create_engine(f"sqlite:///{(tmp_path / 'f.db').as_posix()}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def _db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_db] = _db
    with TestClient(app) as c:
        c.Session = Session
        yield c
    engine.dispose()
    get_settings.cache_clear()


def auth(uid: uuid.UUID, email: str) -> dict:
    return {"Authorization": f"Bearer {make_token(uid, email)}"}


@pytest.fixture()
def owner():
    uid = uuid.uuid4()
    return {"id": uid, "h": auth(uid, "owner@example.com")}


def add_member(client, org_id: str, role: str, email: str) -> dict:
    uid = uuid.uuid4()
    s = client.Session()
    s.add(User(id=uid, email=email))
    s.add(Membership(org_id=uuid.UUID(org_id), user_id=uid, role=role))
    s.commit()
    s.close()
    return {"id": uid, "h": auth(uid, email)}
