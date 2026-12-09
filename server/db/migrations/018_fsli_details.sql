-- FSLI hierarchy and COA mapping.
--   fsli_line_details:    the standard headings, one set of rows per framework
--   fsli_mapping_details: one per client, period and framework
--   coa_mapping_details:  the accounts mapped under a heading, within one fsli_mapping_details row

CREATE TABLE fsli_line_details (
    line_id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    framework   text NOT NULL CHECK (framework IN ('US_GAAP', 'IFRS')),
    statement   text NOT NULL CHECK (statement IN ('BS', 'IS')),
    parent_id   uuid,
    -- the same key in both frameworks where the item matches
    line_key    text NOT NULL,
    label       text NOT NULL CHECK (btrim(label) <> ''),
    node_type   text NOT NULL CHECK (node_type IN ('group', 'line', 'subtotal')),
    -- position among the headings with the same parent
    sort_order  integer NOT NULL,
    -- the default classification of a line; groups and subtotals have none
    monetary    boolean,
    active      boolean NOT NULL DEFAULT true,
    CONSTRAINT fsli_line_details_key_uq UNIQUE (framework, line_key),
    CONSTRAINT fsli_line_details_id_framework_uq UNIQUE (line_id, framework),
    -- a heading's parent belongs to the same framework
    CONSTRAINT fsli_line_details_parent_fk FOREIGN KEY (parent_id, framework)
        REFERENCES fsli_line_details (line_id, framework),
    CONSTRAINT fsli_line_details_monetary_check CHECK ((node_type = 'line') = (monetary IS NOT NULL))
);

CREATE TABLE fsli_mapping_details (
    set_id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL,
    period_id     uuid NOT NULL,
    framework     text NOT NULL CHECK (framework IN ('US_GAAP', 'IFRS')),
    confirmed_by  text,
    confirmed_at  timestamptz,
    CONSTRAINT fsli_mapping_details_period_uq UNIQUE (period_id, framework),
    CONSTRAINT fsli_mapping_details_period_fk FOREIGN KEY (tenant_id, period_id)
        REFERENCES project_details (tenant_id, period_id),
    CONSTRAINT fsli_mapping_details_confirmed_check CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL))
);

CREATE TABLE coa_mapping_details (
    mapping_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    set_id      uuid NOT NULL REFERENCES fsli_mapping_details (set_id) ON DELETE CASCADE,
    -- NULL = every entity; a code overrides the mapping for that entity
    le_code     text,
    lcoa        text NOT NULL CHECK (btrim(lcoa) <> ''),
    line_id     uuid NOT NULL REFERENCES fsli_line_details (line_id),
    -- NULL = follow the heading's default
    monetary    boolean
);

CREATE UNIQUE INDEX coa_mapping_details_account_uq ON coa_mapping_details (set_id, lcoa, COALESCE(le_code, ''));

-- the headings as the FSLI page shows them; US GAAP lists current items first, IFRS non-current first
WITH headings (line_key, parent_key, statement, node_type, label, monetary, us_order, ifrs_order) AS (
    VALUES
        ('bs',     NULL,     'BS', 'group',    'Balance Sheet',                              NULL::boolean, 1, 1),
        ('assets', 'bs',     'BS', 'group',    'Assets',                                     NULL,  1, 1),
        ('ca',     'assets', 'BS', 'group',    'Current assets',                             NULL,  1, 2),
        ('cash',   'ca',     'BS', 'line',     'Cash and cash equivalents',                  true,  1, 1),
        ('sti',    'ca',     'BS', 'line',     'Short-term investments',                     true,  2, 2),
        ('ar',     'ca',     'BS', 'line',     'Accounts receivable, net',                   true,  3, 3),
        ('inv',    'ca',     'BS', 'line',     'Inventories, net',                           false, 4, 4),
        ('cca',    'ca',     'BS', 'line',     'Contract cost assets',                       false, 5, 5),
        ('ppd',    'ca',     'BS', 'line',     'Prepaid expenses and other current assets',  true,  6, 6),
        ('ahs',    'ca',     'BS', 'line',     'Assets held for sale',                       false, 7, 7),
        ('tca',    'ca',     'BS', 'subtotal', 'Total current assets',                       NULL,  8, 8),
        ('nca',    'assets', 'BS', 'group',    'Non-current assets',                         NULL,  2, 1),
        ('ppe',    'nca',    'BS', 'line',     'Property, plant & equipment, net',           false, 1, 1),
        ('intang', 'nca',    'BS', 'line',     'Intangible assets',                          false, 2, 2),
        ('gw',     'nca',    'BS', 'line',     'Goodwill',                                   false, 3, 3),
        ('rou',    'nca',    'BS', 'line',     'Right-of-use assets',                        false, 4, 4),
        ('dta',    'nca',    'BS', 'line',     'Deferred tax assets',                        true,  5, 5),
        ('tnca',   'nca',    'BS', 'subtotal', 'Total non-current assets',                   NULL,  6, 6),
        ('ta',     'assets', 'BS', 'subtotal', 'Total assets',                               NULL,  3, 3),
        ('liab',   'bs',     'BS', 'group',    'Liabilities and stockholders’ equity',       NULL,  2, 2),
        ('cl',     'liab',   'BS', 'group',    'Current liabilities',                        NULL,  1, 2),
        ('ap',     'cl',     'BS', 'line',     'Trade and other payables',                   true,  1, 1),
        ('accr',   'cl',     'BS', 'line',     'Accrued liabilities',                        true,  2, 2),
        ('stb',    'cl',     'BS', 'line',     'Short-term borrowings',                      true,  3, 3),
        ('tcl',    'cl',     'BS', 'subtotal', 'Total current liabilities',                  NULL,  4, 4),
        ('ncl',    'liab',   'BS', 'group',    'Non-current liabilities',                    NULL,  2, 1),
        ('ltb',    'ncl',    'BS', 'line',     'Long-term borrowings',                       true,  1, 1),
        ('dtl',    'ncl',    'BS', 'line',     'Deferred tax liabilities',                   true,  2, 2),
        ('lease',  'ncl',    'BS', 'line',     'Lease liabilities',                          true,  3, 3),
        ('tncl',   'ncl',    'BS', 'subtotal', 'Total non-current liabilities',              NULL,  4, 4),
        ('eq',     'liab',   'BS', 'group',    'Stockholders’ equity',                       NULL,  3, 3),
        ('sc',     'eq',     'BS', 'line',     'Share capital & reserves',                   false, 1, 1),
        ('re',     'eq',     'BS', 'line',     'Retained earnings',                          false, 2, 2),
        ('teq',    'eq',     'BS', 'subtotal', 'Total equity',                               NULL,  3, 3),
        ('is',     NULL,     'IS', 'group',    'Income Statement',                           NULL,  2, 2),
        ('rev',    'is',     'IS', 'line',     'Revenue',                                    false, 1, 1),
        ('cos',    'is',     'IS', 'line',     'Cost of sales',                              false, 2, 2),
        ('opex',   'is',     'IS', 'line',     'Operating expenses',                         false, 3, 3),
        ('fin',    'is',     'IS', 'line',     'Finance costs',                              false, 4, 4),
        ('tax',    'is',     'IS', 'line',     'Income tax expense',                         false, 5, 5)
),
ids AS MATERIALIZED (
    SELECT gen_random_uuid() AS line_id, f.framework, h.*
      FROM headings h CROSS JOIN (VALUES ('US_GAAP'), ('IFRS')) AS f (framework)
)
INSERT INTO fsli_line_details (line_id, framework, statement, parent_id, line_key, label, node_type, sort_order, monetary)
SELECT c.line_id, c.framework, c.statement, p.line_id, c.line_key, c.label, c.node_type,
       CASE c.framework WHEN 'IFRS' THEN c.ifrs_order ELSE c.us_order END, c.monetary
  FROM ids c
  LEFT JOIN ids p ON p.framework = c.framework AND p.line_key = c.parent_key;

-- the page's period: ClientCo Q3 2026, under both frameworks, not yet confirmed
INSERT INTO fsli_mapping_details (tenant_id, period_id, framework)
SELECT pd.tenant_id, pd.period_id, f.framework
  FROM project_details pd
  CROSS JOIN (VALUES ('US_GAAP'), ('IFRS')) AS f (framework)
 WHERE pd.period_id = '00000000-0000-0000-0000-000000000001';
