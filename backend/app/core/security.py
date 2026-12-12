"""Supabase JWT verification. Supports asymmetric keys (JWKS) and the legacy HS256 secret."""
import uuid
from dataclasses import dataclass
from functools import lru_cache

import jwt
from jwt import PyJWKClient

from app.core.config import Settings


class AuthError(Exception):
    pass


@dataclass(frozen=True)
class AuthUser:
    id: uuid.UUID
    email: str | None


@lru_cache(maxsize=4)
def _jwk_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True, lifespan=600)


def verify_token(token: str, settings: Settings) -> AuthUser:
    base = settings.supabase_url.rstrip("/")
    options = {"require": ["exp", "sub"]}
    common = {"audience": settings.jwt_audience, "options": options, "leeway": 10}
    if base:
        common["issuer"] = f"{base}/auth/v1"
    try:
        if settings.supabase_jwt_secret:
            claims = jwt.decode(token, settings.supabase_jwt_secret, algorithms=["HS256"], **common)
        elif base:
            key = _jwk_client(f"{base}/auth/v1/.well-known/jwks.json").get_signing_key_from_jwt(token)
            claims = jwt.decode(token, key.key, algorithms=["RS256", "ES256"], **common)
        else:
            raise AuthError("Authentication is not configured")
        return AuthUser(id=uuid.UUID(claims["sub"]), email=claims.get("email"))
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise AuthError("Invalid or expired token") from exc
