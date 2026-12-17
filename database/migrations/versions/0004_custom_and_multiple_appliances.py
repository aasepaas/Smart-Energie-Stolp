"""Custom appliances, several of the same kind per participant, advice per appliance.

1. appliance_category gets 'other', for appliances that fit no kind (a pool pump, ...).
2. participant_appliances gets a name (what the participant calls it). Existing rows get
   the Dutch label of their kind. A participant may now have several appliances of one
   kind; the name must be unique per participant, so they can be told apart.
3. advice gets appliance_id: the appliance the advice is about. Nullable, and set to null
   when the appliance is deleted, so the advice history stays.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-03
"""

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

# Note: the new enum value cannot be used in this transaction (PostgreSQL rule), so the
# rule "an appliance of kind other needs a name" is checked by the API, and every name
# is NOT NULL anyway.
UPGRADE_SQL = """
ALTER TYPE appliance_category ADD VALUE IF NOT EXISTS 'other';

ALTER TABLE participant_appliances ADD COLUMN name varchar(100);
UPDATE participant_appliances SET name = CASE category::text
    WHEN 'transport'        THEN 'Elektrische auto'
    WHEN 'heat_pump'        THEN 'Warmtepomp'
    WHEN 'air_conditioning' THEN 'Airco'
    WHEN 'washing_machine'  THEN 'Wasmachine'
    WHEN 'dishwasher'       THEN 'Vaatwasser'
    WHEN 'tumble_dryer'     THEN 'Wasdroger'
    WHEN 'water_heater'     THEN 'Elektrische boiler'
    ELSE category::text END;
ALTER TABLE participant_appliances
  ALTER COLUMN name SET NOT NULL,
  ADD CONSTRAINT participant_appliances_name_check CHECK (length(trim(name)) > 0),
  DROP CONSTRAINT participant_appliances_participant_id_category_key,
  ADD CONSTRAINT participant_appliances_participant_id_name_key UNIQUE (participant_id, name);

ALTER TABLE advice
  ADD COLUMN appliance_id uuid REFERENCES participant_appliances (id) ON DELETE SET NULL;
CREATE INDEX advice_appliance_id_idx ON advice (appliance_id);

-- The forecast pipeline writes appliance_id with the other advice fields (repeated
-- evening run). INSERT and SELECT are table-wide already; UPDATE is per column.
GRANT UPDATE (appliance_id) ON advice TO svc_forecast;
"""

DOWNGRADE_SQL = """
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM participant_appliances WHERE category::text = 'other')
     OR EXISTS (SELECT 1 FROM advice WHERE appliance_category::text = 'other')
     OR EXISTS (SELECT 1 FROM participant_appliances
                GROUP BY participant_id, category HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Delete appliances of kind other and duplicate kinds per participant before the downgrade';
  END IF;
END
$$;

DROP INDEX advice_appliance_id_idx;
ALTER TABLE advice DROP COLUMN appliance_id;

ALTER TABLE participant_appliances
  DROP CONSTRAINT participant_appliances_participant_id_name_key,
  DROP CONSTRAINT participant_appliances_name_check,
  DROP COLUMN name,
  ADD CONSTRAINT participant_appliances_participant_id_category_key UNIQUE (participant_id, category);

ALTER TYPE appliance_category RENAME TO appliance_category_0004;
CREATE TYPE appliance_category AS ENUM ('transport', 'heat_pump', 'air_conditioning',
  'washing_machine', 'dishwasher', 'tumble_dryer', 'water_heater');
ALTER TYPE appliance_category OWNER TO ses_owner;
ALTER TABLE participant_appliances
  ALTER COLUMN category TYPE appliance_category USING category::text::appliance_category;
ALTER TABLE advice
  ALTER COLUMN appliance_category TYPE appliance_category
  USING appliance_category::text::appliance_category;
DROP TYPE appliance_category_0004;
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
