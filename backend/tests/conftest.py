import os
import time
import uuid

os.environ.update({
    "ENVIRONMENT": "test",
    "DATABASE_URL": "sqlite://",
    "SUPABASE_URL": "https://test-project.supabase.co",
    "SUPABASE_JWT_SECRET": "test-secret-for-hs256-only-must-be-at-least-32-bytes",
})

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.session import get_db  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Base  # noqa: E402

ISSUER = "https://test-project.supabase.co/auth/v1"


def make_token(sub: uuid.UUID | str, email: str | None = "a@example.com", *, exp_delta: int = 3600,
               aud: str = "authenticated", iss: str = ISSUER, secret: str | None = None) -> str:
    now = int(time.time())
    claims = {"sub": str(sub), "aud": aud, "iss": iss, "iat": now, "exp": now + exp_delta, "role": "authenticated"}
    if email:
        claims["email"] = email
    return jwt.encode(claims, secret or os.environ["SUPABASE_JWT_SECRET"], algorithm="HS256")


@pytest.fixture()
def client():
    get_settings.cache_clear()
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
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
        yield c
    Base.metadata.drop_all(engine)


@pytest.fixture()
def user_a():
    uid = uuid.uuid4()
    return {"id": uid, "headers": {"Authorization": f"Bearer {make_token(uid, 'alice@example.com')}"}}


@pytest.fixture()
def user_b():
    uid = uuid.uuid4()
    return {"id": uid, "headers": {"Authorization": f"Bearer {make_token(uid, 'bob@example.com')}"}}
