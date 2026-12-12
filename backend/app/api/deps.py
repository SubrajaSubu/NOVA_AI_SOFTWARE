import uuid
from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import AuthError, AuthUser, verify_token
from app.db.session import get_db
from app.models import AuditLog, Membership, User

bearer = HTTPBearer(auto_error=False)
DB = Annotated[Session, Depends(get_db)]


def get_auth_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthUser:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    try:
        return verify_token(creds.credentials, settings)
    except AuthError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})


def get_current_user(auth: Annotated[AuthUser, Depends(get_auth_user)], db: DB) -> User:
    """Load (or create on first login) the local user row for the Supabase user."""
    user = db.get(User, auth.id)
    if user is None:
        user = User(id=auth.id, email=auth.email)
        db.add(user)
        db.commit()
    elif auth.email and user.email != auth.email:
        user.email = auth.email
        db.commit()
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_membership(org_id: uuid.UUID, user: CurrentUser, db: DB) -> Membership:
    """Tenant guard: the caller must be a member of the org in the path.
    Returns 404 (not 403) so org ids can't be probed."""
    m = db.scalar(select(Membership).where(Membership.org_id == org_id, Membership.user_id == user.id))
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Organization not found")
    return m


OrgMember = Annotated[Membership, Depends(get_membership)]


def require_role(*roles: str):
    def checker(m: OrgMember) -> Membership:
        if m.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient role")
        return m

    return checker


def audit(db: Session, request: Request, action: str, *, actor: User | None = None,
          org_id: uuid.UUID | None = None, target_type: str | None = None,
          target_id: str | None = None, details: dict | None = None) -> None:
    db.add(AuditLog(
        org_id=org_id, actor_user_id=actor.id if actor else None, action=action,
        target_type=target_type, target_id=target_id,
        ip=request.client.host if request.client else None, details=details or {},
    ))
