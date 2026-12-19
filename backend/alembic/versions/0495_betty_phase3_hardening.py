"""Betty Phase 3 hardening: DB-enforced append-only audit, survivable decisions.

Review of #422 (issue #387):

- The audit log was append-only only by convention. A row trigger now
  refuses any direct UPDATE or DELETE. Referential actions are still
  allowed (an organization or artifact delete cascading, a user delete
  nulling `actor_user_id`): they run inside the foreign-key trigger, so
  `pg_trigger_depth()` is above 1. TRUNCATE is not blocked.
- `betty_phase3_signoff_decisions.actor_user_id` was `ON DELETE
  RESTRICT`, so a user who ever signed off could not be deleted. It is
  now nullable `ON DELETE SET NULL`, and each decision keeps an
  `actor_label` snapshot (the signer's email at decision time, filled
  from `users` for existing rows) so the history stays readable.

Revision ID: 0495_betty_phase3_hardening
Revises: 0494_betty_phase3_artifacts
"""

from alembic import op

revision: str = "0495_betty_phase3_hardening"
down_revision: str = "0494_betty_phase3_artifacts"
branch_labels: None = None
depends_on: None = None

DECISIONS = "betty_phase3_signoff_decisions"
AUDIT = "betty_phase3_audit_log"
FK_NAME = "betty_phase3_signoff_decisions_actor_user_id_fkey"
GUARD_FUNCTION = "betty_phase3_audit_log_append_only"
GUARD_TRIGGER = "betty_phase3_audit_log_append_only_guard"


def _drop_decision_user_fk() -> None:
    # Looked up by catalog, not by name: the original FK was created inline.
    op.execute(
        f"""
        DO $$
        DECLARE fk_name text;
        BEGIN
            FOR fk_name IN
                SELECT conname FROM pg_constraint
                WHERE conrelid = '{DECISIONS}'::regclass
                  AND contype = 'f'
                  AND confrelid = 'users'::regclass
            LOOP
                EXECUTE format('ALTER TABLE {DECISIONS} DROP CONSTRAINT %I', fk_name);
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
        UPDATE {DECISIONS} AS d
        SET actor_label = u.email
        FROM users AS u
        WHERE u.id = d.actor_user_id
        """
    )
    op.execute(f"ALTER TABLE {DECISIONS} ALTER COLUMN actor_user_id DROP NOT NULL")
    _drop_decision_user_fk()
    op.execute(
        f"""
        ALTER TABLE {DECISIONS}
        ADD CONSTRAINT {FK_NAME}
        FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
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
    _drop_decision_user_fk()
    op.execute(f"ALTER TABLE {DECISIONS} ALTER COLUMN actor_user_id SET NOT NULL")
    op.execute(
        f"""
        ALTER TABLE {DECISIONS}
        ADD CONSTRAINT {FK_NAME}
        FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT
        """
    )
    op.execute(f"ALTER TABLE {DECISIONS} DROP COLUMN actor_label")
