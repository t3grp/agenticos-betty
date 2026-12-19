"""Betty Phase 3 hardening: DB-enforced append-only audit, survivable history.

Review of #422 and #429 (issue #387):

- The audit log was append-only only by convention. A row trigger now
  refuses any direct UPDATE or DELETE. Referential actions are still
  allowed (an organization delete cascading, a user delete nulling
  `actor_user_id`, an artifact delete nulling `artifact_row_id`): they run
  inside the foreign-key trigger, so `pg_trigger_depth()` is above 1.
  TRUNCATE is not blocked. Like the trigger in 0080, this guards against
  application and ad-hoc DML, not a table owner who drops the trigger.
- `betty_phase3_audit_log.artifact_row_id` was `ON DELETE CASCADE`, so
  deleting an artifact deleted its audit trail. It is now `SET NULL`; every
  audit row already carries the artifact slug in `detail`.
- `betty_phase3_signoff_decisions.actor_user_id` was `ON DELETE RESTRICT`,
  so a user who ever signed off could not be deleted. It is now nullable
  `ON DELETE SET NULL`, and each decision keeps an `actor_label` snapshot:
  `<actor_role>#<first 8 hex of sha256("<organization_id>:<actor_user_id>")>`,
  a pseudonym with no email or name (existing rows are backfilled the same
  way, so the label matches `betty_phase3_store.actor_label`).

Revision ID: 0495_betty_phase3_hardening
Revises: 0494_betty_phase3_artifacts
"""

from alembic import op

revision: str = "0495_betty_phase3_hardening"
down_revision: str = "0494_betty_phase3_artifacts"
branch_labels: None = None
depends_on: None = None

DECISIONS = "betty_phase3_signoff_decisions"
ARTIFACTS = "betty_phase3_artifacts"
AUDIT = "betty_phase3_audit_log"
FK_NAME = "betty_phase3_signoff_decisions_actor_user_id_fkey"
AUDIT_ARTIFACT_FK_NAME = "betty_phase3_audit_log_artifact_row_id_fkey"
GUARD_FUNCTION = "betty_phase3_audit_log_append_only"
GUARD_TRIGGER = "betty_phase3_audit_log_append_only_guard"


def _drop_fk(table: str, referred_table: str) -> None:
    # Looked up by catalog, not by name: the original FK was created inline.
    op.execute(
        f"""
        DO $$
        DECLARE fk_name text;
        BEGIN
            FOR fk_name IN
                SELECT conname FROM pg_constraint
                WHERE conrelid = '{table}'::regclass
                  AND contype = 'f'
                  AND confrelid = '{referred_table}'::regclass
            LOOP
                EXECUTE format('ALTER TABLE {table} DROP CONSTRAINT %I', fk_name);
            END LOOP;
        END
        $$
        """
    )


def upgrade() -> None:
    # Survivable decisions: nullable actor, SET NULL, label snapshot.
    op.execute(
        f"ALTER TABLE {DECISIONS} ADD COLUMN actor_label VARCHAR(255) NOT NULL DEFAULT ''"
    )
    op.execute(
        f"""
        UPDATE {DECISIONS}
        SET actor_label = actor_role || '#' || left(
            encode(
                sha256(convert_to(organization_id::text || ':' || actor_user_id::text, 'UTF8')),
                'hex'
            ),
            8
        )
        WHERE actor_user_id IS NOT NULL
        """
    )
    op.execute(f"ALTER TABLE {DECISIONS} ALTER COLUMN actor_user_id DROP NOT NULL")
    _drop_fk(DECISIONS, "users")
    op.execute(
        f"""
        ALTER TABLE {DECISIONS}
        ADD CONSTRAINT {FK_NAME}
        FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
        """
    )

    # Audit rows outlive their artifact row.
    _drop_fk(AUDIT, ARTIFACTS)
    op.execute(
        f"""
        ALTER TABLE {AUDIT}
        ADD CONSTRAINT {AUDIT_ARTIFACT_FK_NAME}
        FOREIGN KEY (artifact_row_id) REFERENCES {ARTIFACTS} (id) ON DELETE SET NULL
        """
    )

    # DB-enforced append-only audit log.
    op.execute(
        f"""
        CREATE FUNCTION {GUARD_FUNCTION}()
        RETURNS trigger AS $$
        BEGIN
            IF pg_trigger_depth() > 1 THEN
                -- Referential action (cascade delete, SET NULL on user delete).
                IF TG_OP = 'DELETE' THEN
                    RETURN OLD;
                END IF;
                RETURN NEW;
            END IF;
            RAISE EXCEPTION '{AUDIT} is append-only: % is not allowed', TG_OP
                USING ERRCODE = 'restrict_violation';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        f"""
        CREATE TRIGGER {GUARD_TRIGGER}
        BEFORE UPDATE OR DELETE ON {AUDIT}
        FOR EACH ROW EXECUTE FUNCTION {GUARD_FUNCTION}()
        """
    )


def downgrade() -> None:
    op.execute(f"DROP TRIGGER IF EXISTS {GUARD_TRIGGER} ON {AUDIT}")
    op.execute(f"DROP FUNCTION IF EXISTS {GUARD_FUNCTION}()")

    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM {DECISIONS} WHERE actor_user_id IS NULL) THEN
                RAISE EXCEPTION
                    'Cannot downgrade while sign-off decisions without an actor user exist';
            END IF;
        END
        $$
        """
    )
    _drop_fk(AUDIT, ARTIFACTS)
    op.execute(
        f"""
        ALTER TABLE {AUDIT}
        ADD CONSTRAINT {AUDIT_ARTIFACT_FK_NAME}
        FOREIGN KEY (artifact_row_id) REFERENCES {ARTIFACTS} (id) ON DELETE CASCADE
        """
    )
    _drop_fk(DECISIONS, "users")
    op.execute(f"ALTER TABLE {DECISIONS} ALTER COLUMN actor_user_id SET NOT NULL")
    op.execute(
        f"""
        ALTER TABLE {DECISIONS}
        ADD CONSTRAINT {FK_NAME}
        FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT
        """
    )
    op.execute(f"ALTER TABLE {DECISIONS} DROP COLUMN actor_label")
