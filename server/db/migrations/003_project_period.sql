-- Projects (one per client / tenant) and their reporting periods. Each period is one engagement:
-- legal_entity_master and engagement_config hang off project_period.engagement_id.
--
-- Period keys: the LLD uses YYYY-MM, but projects also run quarterly, half-yearly and annual closes
-- ("Q2 2026", "FY 2025"), and Q4 2025 / FY 2025 would both be 2025-12. So the key names the period
-- itself: 2026-09 (month), 2026-Q3 (quarter), 2026-H1 (half year), FY2025 (fiscal year).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS project (
    tenant_id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_name           text NOT NULL CHECK (btrim(tenant_name) <> ''),
    reporting_framework   text,                          -- e.g. IFRS, Ind AS, US GAAP
    presentation_currency char(3) CHECK (presentation_currency ~ '^[A-Z]{3}$'),
    fiscal_year_end       text,                          -- e.g. 31 Dec, 31 Mar
    status                text NOT NULL DEFAULT 'ONBOARDING'
                          CHECK (status IN ('ONBOARDING', 'ACTIVE', 'ARCHIVED')),
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now()
);

-- one project per client name, ignoring case and surrounding spaces
CREATE UNIQUE INDEX IF NOT EXISTS project_tenant_name_uq ON project (lower(btrim(tenant_name)));

CREATE TABLE IF NOT EXISTS project_period (
    tenant_id      uuid NOT NULL REFERENCES project (tenant_id) ON DELETE CASCADE,
    period_key     text NOT NULL
                   CHECK (period_key ~ '^(\d{4}-(0[1-9]|1[0-2])|\d{4}-Q[1-4]|\d{4}-H[12]|FY\d{4})$'),
    -- the engagement this period is: every engagement-scoped table references it
    engagement_id  uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    period_label   text NOT NULL CHECK (btrim(period_label) <> ''),   -- shown in the UI, e.g. Q3 2026
    period_start   date,
    period_end     date,
    status         text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOFT_CLOSED', 'LOCKED')),
    locked_at      timestamptz,
    locked_by      text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, period_key),
    CHECK (period_start IS NULL OR period_end IS NULL OR period_end >= period_start),
    -- a lock always says when and by whom (LLD: accounting_period_lock_is_attributed)
    CONSTRAINT project_period_lock_is_attributed
        CHECK (status <> 'LOCKED' OR (locked_at IS NOT NULL AND locked_by IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS project_period_tenant_idx ON project_period (tenant_id, period_end DESC);

-- The app has been running against one hard-wired engagement (src/api/engagement.ts). Register it
-- as ClientCo's Q3 2026 period so the existing Legal Entity Master and configuration rows belong to it.
INSERT INTO project (tenant_id, tenant_name, reporting_framework, presentation_currency, fiscal_year_end, status)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'ClientCo Industries Group', 'IFRS', 'USD', '31 Dec', 'ACTIVE')
ON CONFLICT DO NOTHING;

INSERT INTO project_period (tenant_id, period_key, engagement_id, period_label, period_start, period_end, status)
VALUES ('00000000-0000-0000-0000-0000000000c1', '2026-Q3', '00000000-0000-0000-0000-000000000001',
        'Q3 2026', '2026-07-01', '2026-09-30', 'OPEN')
ON CONFLICT DO NOTHING;

-- Engagement-scoped tables now point at a real project period. Any engagement id already in use
-- but not registered above makes this migration fail instead of leaving orphaned rows behind.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'legal_entity_master_period_fk') THEN
        ALTER TABLE legal_entity_master ADD CONSTRAINT legal_entity_master_period_fk
            FOREIGN KEY (engagement_id) REFERENCES project_period (engagement_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'engagement_config_period_fk') THEN
        ALTER TABLE engagement_config ADD CONSTRAINT engagement_config_period_fk
            FOREIGN KEY (engagement_id) REFERENCES project_period (engagement_id);
    END IF;
END $$;
