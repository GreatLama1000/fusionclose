-- The entity's registration ID (CIN in India, company number in the UK, EIN in the US) belongs to the
-- entity, not to its engagement configuration. It moves from the configuration form (field A2, saved as
-- the `entity_id` key inside engagement_config.config) to a column of legal_entity_master.

ALTER TABLE legal_entity_master
    ADD COLUMN IF NOT EXISTS registration_id text
    CHECK (registration_id IS NULL OR (btrim(registration_id) <> '' AND length(registration_id) <= 50));

-- keep what was entered: copy each configuration's CIN to the same entity (same period, same LE Name)
-- when the entity has no registration ID yet
UPDATE legal_entity_master le
   SET registration_id = btrim(c.config ->> 'entity_id'),
       updated_at = now()
  FROM engagement_config c
 WHERE c.period_id = le.period_id
   AND c.le_name = le.le_name
   AND le.registration_id IS NULL
   AND btrim(COALESCE(c.config ->> 'entity_id', '')) <> ''
   AND length(btrim(c.config ->> 'entity_id')) <= 50;

-- the configuration no longer carries it
UPDATE engagement_config
   SET config = config - 'entity_id'
 WHERE config ? 'entity_id';
