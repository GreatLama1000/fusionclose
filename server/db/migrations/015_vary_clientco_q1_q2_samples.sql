-- 013 gave ClientCo's closed periods the same balances as September 2026, so comparing periods showed no movement.
-- Restate the sample TBs of Q2 2026 (85%) and Q1 2026 (70%), in line with the Jul 90% / Aug 95% / Sep 100% run.
-- Revenue stays the balancing line, so every TB still nets to nil. Uploaded (or re-uploaded) TBs are left alone.

WITH targets AS (
    SELECT tb.tb_id, CASE tb.tb_period WHEN '2026-Q2' THEN 0.85 ELSE 0.70 END AS f
      FROM trial_balance_master tb
     WHERE tb.tenant_id = '00000000-0000-0000-0000-0000000000c1'
       AND tb.tb_period IN ('2026-Q1', '2026-Q2')
       AND tb.source_file = 'TB_' || tb.le_code || '_' || tb.tb_period || '.xlsx'
       AND tb.version = 1
       AND tb.lines @> '[{"lcoa": "4010"}]'
),
scaled AS (
    SELECT t.tb_id, l.ord, l.line,
           CASE WHEN l.line ->> 'lcoa' <> '4010' THEN round((l.line ->> 'amount')::numeric * t.f) END AS amount
      FROM targets t
      JOIN trial_balance_master tb USING (tb_id)
      CROSS JOIN LATERAL jsonb_array_elements(tb.lines) WITH ORDINALITY AS l (line, ord)
),
balanced AS (
    -- the Revenue line takes whatever brings the TB back to nil
    SELECT tb_id, ord, line,
           COALESCE(amount, -sum(amount) OVER (PARTITION BY tb_id)) AS amount
      FROM scaled
),
restated AS (
    SELECT tb_id,
           jsonb_agg(jsonb_set(line, '{amount}', to_jsonb(amount)) ORDER BY ord) AS lines,
           COALESCE(sum(amount) FILTER (WHERE amount > 0), 0) AS total_debit,
           COALESCE(-sum(amount) FILTER (WHERE amount < 0), 0) AS total_credit
      FROM balanced
     GROUP BY tb_id
)
UPDATE trial_balance_master tb
   SET lines = r.lines, total_debit = r.total_debit, total_credit = r.total_credit,
       net_amount = r.total_debit - r.total_credit, is_balanced = r.total_debit = r.total_credit
  FROM restated r
 WHERE r.tb_id = tb.tb_id;
