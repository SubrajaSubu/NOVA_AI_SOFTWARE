import re
import secrets
import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, OrgMember, audit, require_role
from app.models import Membership, Organization

router = APIRouter(prefix="/v1", tags=["account"])


class MeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: EmailStr | None
    display_name: str | None


class OrgIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class OrgOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    slug: str
    created_at: datetime | None


class OrgWithRole(OrgOut):
    role: str


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "org"
    return f"{base}-{secrets.token_hex(3)}"


@router.get("/me", response_model=MeOut)
def me(user: CurrentUser) -> MeOut:
    return MeOut.model_validate(user)


@router.get("/orgs", response_model=list[OrgWithRole])
def list_orgs(user: CurrentUser, db: DB) -> list[OrgWithRole]:
    rows = db.execute(
        select(Organization, Membership.role)
        .join(Membership, Membership.org_id == Organization.id)
        .where(Membership.user_id == user.id)
        .order_by(Organization.created_at)
    ).all()
    return [OrgWithRole(**OrgOut.model_validate(o).model_dump(), role=r) for o, r in rows]


@router.post("/orgs", response_model=OrgWithRole, status_code=status.HTTP_201_CREATED)
def create_org(body: OrgIn, request: Request, user: CurrentUser, db: DB) -> OrgWithRole:
    org = Organization(name=body.name.strip(), slug=_slugify(body.name))
    db.add(org)
    db.flush()
    db.add(Membership(org_id=org.id, user_id=user.id, role="owner"))
    audit(db, request, "org.create", actor=user, org_id=org.id, target_type="organization", target_id=str(org.id))
    db.commit()
    db.refresh(org)
    return OrgWithRole(**OrgOut.model_validate(org).model_dump(), role="owner")


@router.get("/orgs/{org_id}", response_model=OrgWithRole)
def get_org(org_id: uuid.UUID, m: OrgMember, db: DB) -> OrgWithRole:
    org = db.get(Organization, org_id)
    return OrgWithRole(**OrgOut.model_validate(org).model_dump(), role=m.role)


@router.patch("/orgs/{org_id}", response_model=OrgWithRole)
def rename_org(
    org_id: uuid.UUID, body: OrgIn, request: Request, user: CurrentUser, db: DB,
    m: Annotated[Membership, Depends(require_role("owner", "admin"))],
) -> OrgWithRole:
    org = db.get(Organization, org_id)
    old = org.name
    org.name = body.name.strip()
    audit(db, request, "org.rename", actor=user, org_id=org.id, target_type="organization",
          target_id=str(org.id), details={"from": old, "to": org.name})
    db.commit()
    return OrgWithRole(**OrgOut.model_validate(org).model_dump(), role=m.role)
