-- project + project_period (003) become one table, project_details: one row per client period.
--   PK (tenant_id, period_key)  — period_key is a UUID; each row is also one engagement (engagement_id).
--   The user picks the months; duration (2026-Q3, 2026-H1, FY2025, …) is derived from them by the database.

-- 1. unhook the engagement-scoped tables from project_period while it is replaced
ALTER TABLE legal_entity_master DROP CONSTRAINT IF EXISTS legal_entity_master_period_fk;
ALTER TABLE engagement_config   DROP CONSTRAINT IF EXISTS engagement_config_period_fk;

-- 2. months picked -> duration label. IMMUTABLE so it can drive a stored generated column.
--    1 month                     -> 2026-09
--    3 months, calendar quarter  -> 2026-Q3
--    6 months, Jan–Jun / Jul–Dec -> 2026-H1 / 2026-H2
--    12 months                   -> FY + the year the period ends (Apr 2025–Mar 2026 -> FY2026)
--    anything else               -> 2026-02..2026-04
CREATE OR REPLACE FUNCTION project_duration(p_start date, p_end date) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    sm int;
    months int;
BEGIN
    IF p_start IS NULL OR p_end IS NULL THEN
        RETURN NULL;
    END IF;
    sm := extract(month FROM p_start)::int;
    months := (extract(year FROM p_end)::int * 12 + extract(month FROM p_end)::int)
            - (extract(year FROM p_start)::int * 12 + sm) + 1;
    RETURN CASE
        WHEN months = 1 THEN to_char(p_start, 'YYYY-MM')
        WHEN months = 3 AND sm IN (1, 4, 7, 10) THEN to_char(p_start, 'YYYY') || '-Q' || ((sm - 1) / 3 + 1)
        WHEN months = 6 AND sm IN (1, 7) THEN to_char(p_start, 'YYYY') || '-H' || (CASE WHEN sm = 1 THEN 1 ELSE 2 END)
        WHEN months = 12 THEN 'FY' || to_char(p_end, 'YYYY')
        ELSE to_char(p_start, 'YYYY-MM') || '..' || to_char(p_end, 'YYYY-MM')
    END;
END $$;

-- 3. project -> project_details, widened to carry the period
ALTER TABLE project RENAME TO project_details;
DROP INDEX IF EXISTS project_tenant_name_uq;          -- a client now has one row per period
ALTER TABLE project_details RENAME COLUMN status TO project_status;
ALTER TABLE project_details RENAME CONSTRAINT project_tenant_name_check TO project_details_tenant_name_check;
ALTER TABLE project_details RENAME CONSTRAINT project_presentation_currency_check TO project_details_presentation_currency_check;
ALTER TABLE project_details RENAME CONSTRAINT project_status_check TO project_details_project_status_check;
ALTER TABLE project_details ALTER COLUMN tenant_id DROP DEFAULT;   -- a client's later periods reuse its id

ALTER TABLE project_details
    ADD COLUMN period_key    uuid NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN engagement_id uuid,
    ADD COLUMN period_start  date,
    ADD COLUMN period_end    date,
    ADD COLUMN period_status text NOT NULL DEFAULT 'OPEN',
    ADD COLUMN locked_at     timestamptz,
    ADD COLUMN locked_by     text;

-- 4. carry over the periods registered in 003 (ClientCo / Q3 2026 → the app's engagement)
UPDATE project_details d
   SET engagement_id = p.engagement_id, period_start = p.period_start, period_end = p.period_end,
       period_status = p.status, locked_at = p.locked_at, locked_by = p.locked_by
  FROM project_period p
 WHERE p.tenant_id = d.tenant_id
   AND p.period_key = (SELECT min(period_key) FROM project_period x WHERE x.tenant_id = d.tenant_id);
DROP TABLE project_period;
-- the single-column key from 003 could only go once project_period (which referenced it) was gone
ALTER TABLE project_details DROP CONSTRAINT project_pkey;
-- a client row from 003 with no period left cannot satisfy the NOT NULL period columns below
DELETE FROM project_details WHERE period_start IS NULL OR period_end IS NULL;

-- 5. rules
ALTER TABLE project_details
    ALTER COLUMN engagement_id SET DEFAULT gen_random_uuid(),
    ALTER COLUMN engagement_id SET NOT NULL,
    ALTER COLUMN period_start  SET NOT NULL,
    ALTER COLUMN period_end    SET NOT NULL,
    ADD COLUMN duration text GENERATED ALWAYS AS (project_duration(period_start, period_end)) STORED,
    ADD CONSTRAINT project_details_pkey PRIMARY KEY (tenant_id, period_key),
    ADD CONSTRAINT project_details_engagement_uq UNIQUE (engagement_id),
    -- whole months only: from the 1st of the first month to the last day of the last month
    ADD CONSTRAINT project_details_period_whole_months CHECK (
        period_start = date_trunc('month', period_start)::date
        AND period_end = (date_trunc('month', period_end) + interval '1 month - 1 day')::date),
    -- between 1 and 12 months
    ADD CONSTRAINT project_details_period_length CHECK (
        period_end >= period_start AND period_end < (period_start + interval '12 months')::date),
    ADD CONSTRAINT project_details_period_status_check
        CHECK (period_status IN ('OPEN', 'SOFT_CLOSED', 'LOCKED')),
    ADD CONSTRAINT project_details_lock_is_attributed
        CHECK (period_status <> 'LOCKED' OR (locked_at IS NOT NULL AND locked_by IS NOT NULL));

-- a client cannot have the same duration twice (e.g. two 2026-Q3 rows)
CREATE UNIQUE INDEX project_details_tenant_duration_uq ON project_details (tenant_id, duration);
CREATE INDEX project_details_tenant_name_idx ON project_details (lower(btrim(tenant_name)));

-- 6. engagement-scoped tables point at a project period again
ALTER TABLE legal_entity_master ADD CONSTRAINT legal_entity_master_period_fk
    FOREIGN KEY (engagement_id) REFERENCES project_details (engagement_id);
ALTER TABLE engagement_config ADD CONSTRAINT engagement_config_period_fk
    FOREIGN KEY (engagement_id) REFERENCES project_details (engagement_id);
