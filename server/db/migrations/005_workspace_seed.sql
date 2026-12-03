-- My Workspace reads project_details. Two facts it shows had no column yet, and the clients and
-- periods it listed were hard-coded in src/screens/Workspace.tsx — they are seeded here instead.

-- entities in scope for the period (for a locked period: the count at sign-off). When the
-- Legal Entity Master has rows for the period's engagement, the live count is shown instead.
ALTER TABLE project_details ADD COLUMN IF NOT EXISTS entity_count integer CHECK (entity_count >= 0);
-- how a closed period was signed off
ALTER TABLE project_details ADD COLUMN IF NOT EXISTS sign_off_status text CHECK (sign_off_status IN ('SIGNED', 'AUDITED'));

-- ClientCo's open Q3 2026 period already exists (migration 003/004)
UPDATE project_details SET entity_count = 30
 WHERE tenant_id = '00000000-0000-0000-0000-0000000000c1' AND duration = '2026-Q3' AND entity_count IS NULL;

INSERT INTO project_details
    (tenant_id, tenant_name, reporting_framework, presentation_currency, fiscal_year_end, project_status,
     period_start, period_end, period_status, locked_at, locked_by, sign_off_status, entity_count)
VALUES
    -- ClientCo Industries Group — closed periods
    ('00000000-0000-0000-0000-0000000000c1', 'ClientCo Industries Group', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2026-04-01', '2026-06-30', 'LOCKED', '2026-04-24T12:00:00Z', 'Amara Mensah', 'SIGNED', 30),
    ('00000000-0000-0000-0000-0000000000c1', 'ClientCo Industries Group', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2026-01-01', '2026-03-31', 'LOCKED', '2026-01-22T12:00:00Z', 'Amara Mensah', 'SIGNED', 29),
    ('00000000-0000-0000-0000-0000000000c1', 'ClientCo Industries Group', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2025-01-01', '2025-12-31', 'LOCKED', '2026-03-18T12:00:00Z', 'Amara Mensah', 'AUDITED', 29),
    ('00000000-0000-0000-0000-0000000000c1', 'ClientCo Industries Group', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2025-07-01', '2025-09-30', 'LOCKED', '2025-10-19T12:00:00Z', 'Amara Mensah', 'SIGNED', 27),

    -- Meridian Capital Partners — latest period Q2 2026, already locked
    ('00000000-0000-0000-0000-0000000000c2', 'Meridian Capital Partners', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2026-04-01', '2026-06-30', 'LOCKED', '2026-07-24T12:00:00Z', 'Amara Mensah', 'SIGNED', 12),
    ('00000000-0000-0000-0000-0000000000c2', 'Meridian Capital Partners', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2026-01-01', '2026-03-31', 'LOCKED', '2026-01-23T12:00:00Z', 'Amara Mensah', 'SIGNED', 12),
    ('00000000-0000-0000-0000-0000000000c2', 'Meridian Capital Partners', 'IFRS', 'USD', '31 Dec', 'ACTIVE',
     '2025-01-01', '2025-12-31', 'LOCKED', '2026-02-27T12:00:00Z', 'Amara Mensah', 'AUDITED', 11),

    -- Halcyon Foods Holding — onboarding, first period not closed yet
    ('00000000-0000-0000-0000-0000000000c3', 'Halcyon Foods Holding', 'IFRS', NULL, '31 Dec', 'ONBOARDING',
     '2026-07-01', '2026-09-30', 'OPEN', NULL, NULL, NULL, 8)
ON CONFLICT DO NOTHING;
