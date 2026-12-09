"""More flexible appliances and a read function for the tariffs.

1. appliance_category gets washing_machine, dishwasher, tumble_dryer and water_heater
   (used by participant_appliances.category and advice.appliance_category).
2. tariff_settings() returns only the settings whose key starts with 'tariff_'.
   Participants may not read the settings table, but they need the tariffs for the
   price indication; this SECURITY DEFINER function gives them just those rows.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-02
"""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

NEW_CATEGORIES = ("washing_machine", "dishwasher", "tumble_dryer", "water_heater")

UPGRADE_SQL = "\n".join(
    f"ALTER TYPE appliance_category ADD VALUE IF NOT EXISTS '{c}';" for c in NEW_CATEGORIES
) + """

CREATE FUNCTION tariff_settings()
  RETURNS TABLE (key varchar, value jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $f$
    SELECT s.key, s.value FROM settings s WHERE s.key LIKE 'tariff\\_%'
  $f$;
ALTER FUNCTION tariff_settings() OWNER TO ses_owner;
REVOKE EXECUTE ON FUNCTION tariff_settings() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION tariff_settings() TO web_participant, web_admin;
"""

# PostgreSQL cannot remove enum values, so the type is rebuilt (as in 0002).
DOWNGRADE_SQL = """
DROP FUNCTION tariff_settings();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM participant_appliances WHERE category::text IN %(new)s)
     OR EXISTS (SELECT 1 FROM advice WHERE appliance_category::text IN %(new)s) THEN
    RAISE EXCEPTION 'Delete appliances and advice of the new categories before the downgrade';
  END IF;
END
$$;

ALTER TYPE appliance_category RENAME TO appliance_category_0003;
CREATE TYPE appliance_category AS ENUM ('transport', 'heat_pump', 'air_conditioning');
ALTER TYPE appliance_category OWNER TO ses_owner;
ALTER TABLE participant_appliances
  ALTER COLUMN category TYPE appliance_category USING category::text::appliance_category;
ALTER TABLE advice
  ALTER COLUMN appliance_category TYPE appliance_category
  USING appliance_category::text::appliance_category;
DROP TYPE appliance_category_0003;
""" % {"new": "(" + ", ".join(f"'{c}'" for c in NEW_CATEGORIES) + ")"}


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
