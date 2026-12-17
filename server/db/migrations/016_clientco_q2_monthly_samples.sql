-- Monthly sample TBs for April and May 2026 in ClientCo's Q2 2026 period; June is the quarter's own TB.
-- Run: Mar 70% (the Q1 TB), Apr 75%, May 80%, Jun 85% (the Q2 TB) of September 2026.
-- Each is scaled from the entity's Q2 TB (85%), with Revenue as the balancing line, so every TB nets to nil.

WITH months (tb_period, f, uploaded_at) AS (
    VALUES ('2026-04', 0.75 / 0.85, timestamptz '2026-05-06'),
           ('2026-05', 0.80 / 0.85, timestamptz '2026-06-06')
),
scaled AS (
    SELECT tb.tenant_id, tb.period_id, tb.le_code, m.tb_period, m.uploaded_at, l.ord, l.line,
           CASE WHEN l.line ->> 'lcoa' <> '4010' THEN round((l.line ->> 'amount')::numeric * m.f) END AS amount
      FROM trial_balance_master tb
      CROSS JOIN months m
      CROSS JOIN LATERAL jsonb_array_elements(tb.lines) WITH ORDINALITY AS l (line, ord)
     WHERE tb.tenant_id = '00000000-0000-0000-0000-0000000000c1'
       AND tb.tb_period = '2026-Q2'
       AND tb.source_file = 'TB_' || tb.le_code || '_2026-Q2.xlsx'
       AND tb.lines @> '[{"lcoa": "4010"}]'
),
balanced AS (
    SELECT tenant_id, period_id, le_code, tb_period, uploaded_at, ord, line,
           COALESCE(amount, -sum(amount) OVER (PARTITION BY period_id, le_code, tb_period)) AS amount
      FROM scaled
),
tbs AS (
    SELECT tenant_id, period_id, le_code, tb_period, uploaded_at,
           jsonb_agg(jsonb_set(line, '{amount}', to_jsonb(amount)) ORDER BY ord) AS lines,
           count(*)::int AS line_count,
           COALESCE(sum(amount) FILTER (WHERE amount > 0), 0) AS total_debit,
           COALESCE(-sum(amount) FILTER (WHERE amount < 0), 0) AS total_credit
      FROM balanced
     GROUP BY tenant_id, period_id, le_code, tb_period, uploaded_at
)
INSERT INTO trial_balance_master
    (tenant_id, period_id, le_code, tb_period, lines, line_count, total_debit, total_credit, net_amount, is_balanced,
     source_file, uploaded_by, created_at, updated_at)
SELECT tenant_id, period_id, le_code, tb_period, lines, line_count, total_debit, total_credit,
       total_debit - total_credit, total_debit = total_credit,
       'TB_' || le_code || '_' || tb_period || '.xlsx', 'Amara Mensah', uploaded_at, uploaded_at
  FROM tbs
ON CONFLICT ON CONSTRAINT trial_balance_master_entity_period_uq DO NOTHING;
