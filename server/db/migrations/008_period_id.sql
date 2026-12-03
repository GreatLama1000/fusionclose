-- Periods replace engagements as the key everything hangs off.
--   project_details:     PK (tenant_id, period_id); period_id is also UNIQUE so child tables can reference it
--   legal_entity_master: period_id (FK -> project_details.period_id) replaces engagement_id
--   engagement_config:   period_id (FK -> project_details.period_id) replaces engagement_id
-- Every period's new period_id is its old engagement_id, so existing child rows stay attached to the
-- same period without remapping (ClientCo Q3 2026 keeps 00000000-0000-0000-0000-000000000001).

-- 1. unhook the child tables from project_details.engagement_id
ALTER TABLE legal_entity_master DROP CONSTRAINT legal_entity_master_period_fk;
ALTER TABLE engagement_config   DROP CONSTRAINT engagement_config_period_fk;

-- 2. project_details: period_key takes the engagement_id value, then engagement_id goes
UPDATE project_details SET period_key = engagement_id;
ALTER TABLE project_details DROP CONSTRAINT project_details_engagement_uq;
ALTER TABLE project_details DROP COLUMN engagement_id;
ALTER TABLE project_details RENAME COLUMN period_key TO period_id;      -- PK (tenant_id, period_id) follows
ALTER TABLE project_details ADD CONSTRAINT project_details_period_id_uq UNIQUE (period_id);

-- 3. legal_entity_master: engagement_id -> period_id (unique key, parent FK and index follow the rename)
ALTER TABLE legal_entity_master RENAME COLUMN engagement_id TO period_id;
ALTER TABLE legal_entity_master RENAME CONSTRAINT legal_entity_master_engagement_id_le_code_key TO legal_entity_master_period_id_le_code_key;
ALTER TABLE legal_entity_master RENAME CONSTRAINT legal_entity_master_engagement_id_parent_code_fkey TO legal_entity_master_period_id_parent_code_fkey;
ALTER TABLE legal_entity_master ADD CONSTRAINT legal_entity_master_period_fk
    FOREIGN KEY (period_id) REFERENCES project_details (period_id);

-- 4. engagement_config: engagement_id -> period_id (PK becomes (period_id, le_name))
ALTER TABLE engagement_config RENAME COLUMN engagement_id TO period_id;
ALTER TABLE engagement_config ADD CONSTRAINT engagement_config_period_fk
    FOREIGN KEY (period_id) REFERENCES project_details (period_id);
