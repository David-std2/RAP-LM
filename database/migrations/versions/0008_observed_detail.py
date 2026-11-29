"""Optional incident detail and joint corridor counts for published runs.

Revision ID: 0008
"""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    ALTER TABLE corridor ADD COLUMN by_type jsonb, ADD COLUMN by_cut jsonb;
    CREATE TABLE observed_case_group (
        run_id varchar(60) NOT NULL,
        period_id varchar(24) NOT NULL,
        representation_id varchar(40) NOT NULL,
        unit_id varchar(20) NOT NULL,
        by_type jsonb NOT NULL,
        cases jsonb NOT NULL,
        PRIMARY KEY (run_id, period_id, representation_id, unit_id),
        FOREIGN KEY (run_id, period_id) REFERENCES run_period ON DELETE CASCADE,
        FOREIGN KEY (representation_id, unit_id) REFERENCES spatial_unit
    );
    DO $$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'raplm_reader') THEN
            GRANT SELECT ON observed_case_group TO raplm_reader;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'raplm_publisher') THEN
            GRANT SELECT, INSERT, DELETE ON observed_case_group TO raplm_publisher;
        END IF;
    END $$;
    """)


def downgrade() -> None:
    op.execute("""
    DROP TABLE observed_case_group;
    ALTER TABLE corridor DROP COLUMN by_cut, DROP COLUMN by_type;
    """)
