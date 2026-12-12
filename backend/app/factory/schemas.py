"""Request bodies for the Software Factory API."""
from typing import Literal

from pydantic import BaseModel, Field

Platform = Literal["Web", "Android", "iOS", "Tablet", "Desktop"]


class DesignPreferences(BaseModel):
    """The owner's look & feel answers, used by the UI/UX Designer and the Prototype Generator."""
    style: Literal["Modern gradient", "Glassmorphism", "Minimal", "Playful", "Corporate", "Dark neon"] = "Modern gradient"
    animations: Literal["none", "subtle", "rich"] = "subtle"
    imagery: Literal["photos", "illustrations", "icons"] = "photos"
    dark_mode: bool = False
    brand_notes: str = Field(default="", max_length=2000)


class ProjectCreate(BaseModel):
    org_id: str | None = None
    name: str = Field(min_length=2, max_length=200)
    description: str = Field(default="", max_length=20000)
    platforms: list[Platform] = Field(default_factory=lambda: ["Web"], min_length=1, max_length=5)
    frontend: str = Field(default="Recommend for me", max_length=100)
    backend: str = Field(default="Recommend for me", max_length=100)
    database: str = Field(default="Recommend for me", max_length=100)
    erp: str = Field(default="None", max_length=100)
    design_preferences: DesignPreferences = Field(default_factory=DesignPreferences)
    start: bool = True  # start the analysis right away


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=20000)
    platforms: list[Platform] | None = Field(default=None, min_length=1, max_length=5)
    frontend: str | None = Field(default=None, max_length=100)
    backend: str | None = Field(default=None, max_length=100)
    database: str | None = Field(default=None, max_length=100)
    erp: str | None = Field(default=None, max_length=100)
    design_preferences: DesignPreferences | None = None


class FeedbackRequest(BaseModel):
    feedback: str = Field(default="", max_length=10000)


class DecisionRequest(BaseModel):
    gate: Literal["REQUIREMENTS", "ARCHITECTURE", "PROTOTYPE", "GENERATE_PRODUCTION_CODE", "INSTALL_DEPENDENCIES",
                  "RUN_TESTS", "BUG_FIX", "DELIVERY", "DEPLOY"]
    decision: Literal["APPROVE", "REQUEST_CHANGES", "REJECT"]
    # The hash the reviewer actually looked at. Must equal the current artifact hash, or the decision is refused.
    artifact_sha256: str = Field(min_length=64, max_length=64, pattern="^[0-9a-f]{64}$")
    comment: str = Field(default="", max_length=5000)


class BugUpdate(BaseModel):
    status: Literal["OPEN", "FIXED", "WONT_FIX"]


class DevLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    name: str = Field(default="", max_length=120)


class AssistantRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
