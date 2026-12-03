-- A period's entity count is not stored: it is the number of legal_entity_master rows for the
-- period's engagement (one tenant + period), counted when My Workspace is read.
ALTER TABLE project_details DROP COLUMN IF EXISTS entity_count;
