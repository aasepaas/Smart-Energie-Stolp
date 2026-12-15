"""Changing passwords: a temporary password must be changed at the first login.

1. users.must_change_password: set when an administrator creates an account or resets
   its password (a temporary password), cleared when the user picks their own.
2. auth_user_by_email() also returns the email and must_change_password (the return
   type changes, so the function is dropped and created again).
3. auth_user_by_id() and set_own_password(): SECURITY DEFINER functions for the Frontend
   API (as ses_frontend, like logging in), so any user can change their own password
   after giving the current one. No role gets UPDATE on password_hash for this.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-10
"""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

UPGRADE_SQL = """
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
GRANT SELECT (must_change_password) ON users TO web_participant, web_admin;
GRANT INSERT (must_change_password), UPDATE (must_change_password) ON users TO web_admin;

DROP FUNCTION auth_user_by_email(text);
CREATE FUNCTION auth_user_by_email(p_email text)
  RETURNS TABLE (user_id uuid, email varchar, password_hash varchar, user_role user_role,
                 participant_id uuid, must_change_password boolean)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $f$
    SELECT u.id, u.email, u.password_hash, u.role, u.participant_id, u.must_change_password
    FROM users u WHERE u.email = p_email
  $f$;

CREATE FUNCTION auth_user_by_id(p_user_id uuid)
  RETURNS TABLE (user_id uuid, email varchar, password_hash varchar, user_role user_role,
                 participant_id uuid, must_change_password boolean)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $f$
    SELECT u.id, u.email, u.password_hash, u.role, u.participant_id, u.must_change_password
    FROM users u WHERE u.id = p_user_id
  $f$;

-- The API checks the current password first; this only stores the new hash
CREATE FUNCTION set_own_password(p_user_id uuid, p_password_hash varchar)
  RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $f$
    UPDATE users SET password_hash = p_password_hash, must_change_password = false
    WHERE id = p_user_id
    RETURNING true
  $f$;

ALTER FUNCTION auth_user_by_email(text) OWNER TO ses_owner;
ALTER FUNCTION auth_user_by_id(uuid) OWNER TO ses_owner;
ALTER FUNCTION set_own_password(uuid, varchar) OWNER TO ses_owner;
REVOKE EXECUTE ON FUNCTION auth_user_by_email(text), auth_user_by_id(uuid),
                           set_own_password(uuid, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_user_by_email(text), auth_user_by_id(uuid),
                          set_own_password(uuid, varchar) TO ses_frontend;
"""

DOWNGRADE_SQL = """
DROP FUNCTION set_own_password(uuid, varchar);
DROP FUNCTION auth_user_by_id(uuid);
DROP FUNCTION auth_user_by_email(text);
CREATE FUNCTION auth_user_by_email(p_email text)
  RETURNS TABLE (user_id uuid, password_hash varchar, user_role user_role, participant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $f$
    SELECT u.id, u.password_hash, u.role, u.participant_id FROM users u WHERE u.email = p_email
  $f$;
ALTER FUNCTION auth_user_by_email(text) OWNER TO ses_owner;
REVOKE EXECUTE ON FUNCTION auth_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_user_by_email(text) TO ses_frontend;
ALTER TABLE users DROP COLUMN must_change_password;
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
