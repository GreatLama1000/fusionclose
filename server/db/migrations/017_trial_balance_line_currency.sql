-- Every trial balance line carries its currency:
--   lines: [{ "lcoa": "1010", "description": "Cash at bank", "bu": "Treasury", "currency": "EUR", "amount": 6204000 }, …]
-- Lines filed before this get their entity's local currency from that period's Legal Entity Master.

UPDATE trial_balance_master tb
   SET lines = (
         SELECT jsonb_agg(CASE WHEN l.line ->> 'currency' IS NULL
                               THEN l.line || jsonb_build_object('currency', le.local_currency)
                               ELSE l.line END ORDER BY l.ord)
           FROM jsonb_array_elements(tb.lines) WITH ORDINALITY AS l (line, ord))
  FROM legal_entity_master le
 WHERE le.period_id = tb.period_id AND le.le_code = tb.le_code
   AND tb.line_count > 0;
