"""Read function for the expected feed-in and consumption of the whole community.

community_forecast(start, end) adds up the expected values (P50) of the most recent
forecast of every participant per quarter hour. Participants may only read their own
forecasts (row-level security); this SECURITY DEFINER function gives them the total
only, and only for quarters with at least 3 participants, so no individual forecast can
be worked out from it. P10 and P90 are left out: quantiles cannot be added up.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-03
"""

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

MIN_PARTICIPANTS = 3

UPGRADE_SQL = f"""
CREATE FUNCTION community_forecast(p_start timestamptz, p_end timestamptz)
  RETURNS TABLE (ts timestamptz, to_grid_kwh numeric, from_grid_kwh numeric,
                 participant_count integer)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $f$
    SELECT f.ts, sum(coalesce(f.to_grid_p50, 0)), sum(coalesce(f.from_grid_p50, 0)), count(*)::int
    FROM (
      SELECT DISTINCT ON (participant_id, ts) participant_id, ts, to_grid_p50, from_grid_p50
      FROM forecasts
      WHERE ts >= p_start AND ts < p_end
      ORDER BY participant_id, ts, run_date DESC
    ) f
    GROUP BY f.ts
    HAVING count(*) >= {MIN_PARTICIPANTS}
    ORDER BY f.ts
  $f$;
ALTER FUNCTION community_forecast(timestamptz, timestamptz) OWNER TO ses_owner;
REVOKE EXECUTE ON FUNCTION community_forecast(timestamptz, timestamptz) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION community_forecast(timestamptz, timestamptz) TO web_participant, web_admin;
"""

DOWNGRADE_SQL = "DROP FUNCTION community_forecast(timestamptz, timestamptz);"


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
