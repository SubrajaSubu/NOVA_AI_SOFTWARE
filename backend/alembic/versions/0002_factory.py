"""software factory tables

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-12
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TABLES = ("factory_projects", "factory_artifacts", "factory_approvals", "factory_jobs", "factory_agent_runs",
          "factory_bugs")


def _ts(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _project_fk() -> sa.Column:
    return sa.Column("project_id", sa.Uuid(), sa.ForeignKey("factory_projects.id", ondelete="CASCADE"), nullable=False)


def upgrade() -> None:
    op.create_table(
        "factory_projects",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("org_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("platforms", sa.JSON(), nullable=False),
        sa.Column("frontend", sa.String(100), nullable=False),
        sa.Column("backend", sa.String(100), nullable=False),
        sa.Column("database", sa.String(100), nullable=False),
        sa.Column("erp", sa.String(100), nullable=False),
        sa.Column("design_preferences", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(40), nullable=False),
        _ts("created_at"), _ts("updated_at"),
    )
    op.create_index("ix_factory_projects_org_created", "factory_projects", ["org_id", "created_at"])
    op.create_table(
        "factory_artifacts",
        sa.Column("id", sa.Uuid(), primary_key=True), _project_fk(),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        _ts("created_at"),
        sa.UniqueConstraint("project_id", "kind", "version", name="uq_factory_artifacts_version"),
    )
    op.create_index("ix_factory_artifacts_project_kind", "factory_artifacts", ["project_id", "kind"])
    op.create_table(
        "factory_approvals",
        sa.Column("id", sa.Uuid(), primary_key=True), _project_fk(),
        sa.Column("gate", sa.String(40), nullable=False),
        sa.Column("decision", sa.String(20), nullable=False),
        sa.Column("artifact_kind", sa.String(40), nullable=False),
        sa.Column("artifact_version", sa.Integer(), nullable=False),
        sa.Column("artifact_sha256", sa.String(64), nullable=False),
        sa.Column("comment", sa.Text(), nullable=False),
        sa.Column("decided_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("decided_role", sa.String(20), nullable=False),
        _ts("created_at"),
    )
    op.create_index("ix_factory_approvals_project_gate", "factory_approvals", ["project_id", "gate"])
    op.create_table(
        "factory_jobs",
        sa.Column("id", sa.Uuid(), primary_key=True), _project_fk(),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("progress", sa.String(300), nullable=False),
        sa.Column("error", sa.Text(), nullable=False),
        sa.Column("correlation_id", sa.String(40), nullable=False),
        sa.Column("requested_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        _ts("created_at"), _ts("started_at", True), _ts("finished_at", True),
    )
    op.create_index("ix_factory_jobs_status", "factory_jobs", ["status"])
    op.create_index("ix_factory_jobs_project", "factory_jobs", ["project_id"])
    op.create_table(
        "factory_agent_runs",
        sa.Column("id", sa.Uuid(), primary_key=True), _project_fk(),
        sa.Column("job_id", sa.Uuid(), sa.ForeignKey("factory_jobs.id", ondelete="SET NULL")),
        sa.Column("agent", sa.String(60), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("provider", sa.String(40), nullable=False),
        sa.Column("model", sa.String(80), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("error", sa.Text(), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=False),
        sa.Column("output_tokens", sa.Integer(), nullable=False),
        sa.Column("cache_read_tokens", sa.Integer(), nullable=False),
        sa.Column("cache_write_tokens", sa.Integer(), nullable=False),
        sa.Column("cost_usd", sa.Float()),
        _ts("started_at"), _ts("finished_at", True),
    )
    op.create_index("ix_factory_agent_runs_project", "factory_agent_runs", ["project_id"])
    op.create_table(
        "factory_bugs",
        sa.Column("id", sa.Uuid(), primary_key=True), _project_fk(),
        sa.Column("source", sa.String(30), nullable=False),
        sa.Column("severity", sa.String(20), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("detail", sa.Text(), nullable=False),
        sa.Column("file", sa.String(400), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        _ts("created_at"), _ts("updated_at"),
    )
    op.create_index("ix_factory_bugs_project", "factory_bugs", ["project_id"])

    if op.get_bind().dialect.name == "postgresql":
        for t in TABLES:  # same policy as 0001: only the backend's DB role can read these
            op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    for idx, table in (("ix_factory_bugs_project", "factory_bugs"), ("ix_factory_agent_runs_project", "factory_agent_runs"),
                       ("ix_factory_jobs_project", "factory_jobs"), ("ix_factory_jobs_status", "factory_jobs"),
                       ("ix_factory_approvals_project_gate", "factory_approvals"),
                       ("ix_factory_artifacts_project_kind", "factory_artifacts"),
                       ("ix_factory_projects_org_created", "factory_projects")):
        op.drop_index(idx, table_name=table)
    for t in reversed(TABLES):
        op.drop_table(t)
