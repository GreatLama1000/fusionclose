-- A readable, unique id for each saved engagement configuration:
--   <LE Code>_config<running number, at least 4 digits>   e.g. DE01_config0001, FR01_config0002
-- The running number comes from one sequence for the whole table, so ids never repeat (an edited
-- configuration keeps its id; a deleted one's number is not reused). (period_id, le_name) stays the PK.

CREATE SEQUENCE IF NOT EXISTS engagement_config_seq START 1;

ALTER TABLE engagement_config ADD COLUMN IF NOT EXISTS config_id text;

-- number the configurations saved so far in the order they were created
WITH numbered AS (
    SELECT c.period_id, c.le_name,
           COALESCE((SELECT min(le.le_code) FROM legal_entity_master le
                      WHERE le.period_id = c.period_id AND le.le_name = c.le_name), 'CFG') AS code,
           row_number() OVER (ORDER BY c.created_at, c.le_name) AS n
      FROM engagement_config c
     WHERE c.config_id IS NULL
)
UPDATE engagement_config c
   SET config_id = x.code || '_config' || lpad(x.n::text, greatest(4, length(x.n::text)), '0')
  FROM numbered x
 WHERE x.period_id = c.period_id AND x.le_name = c.le_name;

-- the next new configuration continues from the last number handed out
SELECT setval('engagement_config_seq', (SELECT count(*) FROM engagement_config) + 1, false);

ALTER TABLE engagement_config ALTER COLUMN config_id SET NOT NULL;
ALTER TABLE engagement_config ADD CONSTRAINT engagement_config_config_id_uq UNIQUE (config_id);
