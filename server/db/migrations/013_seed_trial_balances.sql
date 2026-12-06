-- Sample trial balances for the seeded client periods.
--   ClientCo Q3 2026 (open): monthly TBs for Jul, Aug, Sep 2026 for every active entity except JV01
--                            (the joint venture has not reported yet — the stage reads "In progress").
--   Every LOCKED period:     one TB per active entity for the period itself (2026-Q2, FY2025, …).
--   Halcyon (onboarding) and deconsolidated entities get none.
-- Lines use the 10-account sample chart of the Financial Data Layer; each entity's balances are scaled by a
-- fixed factor derived from its LE Code, and Revenue is the balancing line, so every TB nets to nil.

WITH coa (ord, lcoa, description, bu, base) AS (
    VALUES
        (1, '1010', 'Cash at bank',                    'Treasury',     6204000),
        (2, '1210', 'Trade receivables — third party', 'Sales',        9876000),
        (3, '1500', 'Property, plant & equipment',     'Operations',  18420000),
        (4, '5010', 'Cost of sales',                   'Operations',  42600000),
        (5, '6010', 'Operating expenses',              'Corporate',   15900000),
        (6, '2010', 'Trade payables',                  'Procurement', -12580000),
        (7, '2500', 'Bank borrowings',                 'Treasury',    -14200000),
        (8, '3000', 'Share capital',                   'Corporate',    -5000000),
        (9, '3100', 'Retained earnings b/f',           'Corporate',    -3320000)
),
targets AS (
    -- the open period: one TB per month
    SELECT pd.period_id, le.le_code, m.tb_period, m.f,
           (m.tb_period || '-01')::date + interval '1 month 5 days' AS uploaded_at
      FROM project_details pd
      JOIN legal_entity_master le ON le.period_id = pd.period_id
      CROSS JOIN (VALUES ('2026-07', 0.90), ('2026-08', 0.95), ('2026-09', 1.00)) AS m (tb_period, f)
     WHERE pd.period_id = '00000000-0000-0000-0000-000000000001'
       AND le.consolidation_method <> 'Deconsolidated'
       AND le.le_code <> 'JV01'
    UNION ALL
    -- closed periods: one TB for the period
    SELECT pd.period_id, le.le_code, pd.duration, 1.0, pd.locked_at - interval '5 days'
      FROM project_details pd
      JOIN legal_entity_master le ON le.period_id = pd.period_id
     WHERE pd.period_status = 'LOCKED'
       AND le.consolidation_method <> 'Deconsolidated'
),
scaled AS (
    -- entity scale 0.25–1.44, fixed per LE Code
    SELECT t.period_id, t.le_code, t.tb_period, t.uploaded_at, c.ord, c.lcoa, c.description, c.bu,
           round(c.base * t.f * (0.25 + (abs(hashtext(t.le_code)) % 120) / 100.0)) AS amount
      FROM targets t CROSS JOIN coa c
),
lines AS (
    SELECT period_id, le_code, tb_period, uploaded_at, ord, lcoa, description, bu, amount FROM scaled
    UNION ALL
    -- Revenue balances the TB to nil
    SELECT period_id, le_code, tb_period, uploaded_at, 10, '4010', 'Revenue — goods', 'Sales', -sum(amount)
      FROM scaled GROUP BY period_id, le_code, tb_period, uploaded_at
),
tbs AS (
    SELECT period_id, le_code, tb_period, uploaded_at,
           jsonb_agg(jsonb_build_object('lcoa', lcoa, 'description', description, 'bu', bu, 'amount', amount) ORDER BY ord) AS lines,
           count(*)::int AS line_count,
           COALESCE(sum(amount) FILTER (WHERE amount > 0), 0) AS total_debit,
           COALESCE(-sum(amount) FILTER (WHERE amount < 0), 0) AS total_credit
      FROM lines
     GROUP BY period_id, le_code, tb_period, uploaded_at
)
INSERT INTO trial_balance_master
    (period_id, le_code, tb_period, lines, line_count, total_debit, total_credit, net_amount, is_balanced,
     source_file, uploaded_by, created_at, updated_at)
SELECT period_id, le_code, tb_period, lines, line_count, total_debit, total_credit,
       total_debit - total_credit, total_debit = total_credit,
       'TB_' || le_code || '_' || tb_period || '.xlsx', 'Amara Mensah', uploaded_at, uploaded_at
  FROM tbs
ON CONFLICT ON CONSTRAINT trial_balance_master_entity_period_uq DO NOTHING;
