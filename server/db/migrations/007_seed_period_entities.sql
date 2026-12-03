-- Dummy Legal Entity Master rows for the seeded client periods (migration 005), so My Workspace's
-- entity counts — which are counted from legal_entity_master — match the figures the screen used to
-- hard-code. ClientCo's open Q3 2026 period (the app's working engagement) already has real rows and
-- is left alone.
--
-- Each client has an ordered pool of entities (parents always before their children). A period gets
-- every pool entity acquired on or before its period end, which yields:
--   ClientCo  Q3 2025 27 · FY 2025 29 · Q1 2026 29 · Q2 2026 30
--   Meridian  FY 2025 11 · Q1 2026 12 · Q2 2026 12
--   Halcyon   Q3 2026 8

WITH pool (tenant_id, ord, code, name, parent, entity_type, country, direct, indirect, method, structure,
           ccy, gaap, fye, acquired, disposed) AS (
  VALUES
    -- ClientCo Industries Group: the 8 entities of the live period ...
    ('00000000-0000-0000-0000-0000000000c1'::uuid,  1, 'GRP00',  'ClientCo Industries Group', NULL,     'Ultimate parent',      'United States',   100, 0,  'Full consolidation', 'Group',          'USD', 'US GAAP',       '31 Dec', DATE '2010-01-01', NULL::date),
    ('00000000-0000-0000-0000-0000000000c1',  2, 'US01',   'US Holdings Inc.',          'GRP00',  'Subsidiary',           'United States',   100, 0,  'Full consolidation', 'Group',          'USD', 'US GAAP',       '31 Dec', '2018-03-12', NULL),
    ('00000000-0000-0000-0000-0000000000c1',  3, 'EU-SUB', 'EMEA Holding B.V.',         'US01',   'Intermediate holding', 'Netherlands',     100, 0,  'Sub-consolidation',  'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2016-06-30', NULL),
    ('00000000-0000-0000-0000-0000000000c1',  4, 'DE01',   'Germany GmbH',              'EU-SUB', 'Subsidiary',           'Germany',         100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'HGB (Local)',   '31 Dec', '2015-07-04', NULL),
    ('00000000-0000-0000-0000-0000000000c1',  5, 'FR01',   'France SAS',                'EU-SUB', 'Subsidiary',           'France',          80,  0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'PCG (Local)',   '31 Dec', '2019-09-21', NULL),
    ('00000000-0000-0000-0000-0000000000c1',  6, 'IN01',   'Bharat Services Pvt Ltd',   'EU-SUB', 'Subsidiary',           'India',           60,  15, 'Full consolidation', 'APAC sub-group', 'INR', 'Ind AS',        '31 Mar', '2022-11-08', NULL),
    ('00000000-0000-0000-0000-0000000000c1',  7, 'JV01',   'Nordic JV AS',              'US01',   'Joint venture',        'Norway',          50,  0,  'Equity method',      NULL,             'NOK', 'NGAAP (Local)', '31 Dec', '2021-02-15', NULL),
    ('00000000-0000-0000-0000-0000000000c1',  8, 'ES01',   'Iberia SL',                 'EU-SUB', 'Subsidiary',           'Spain',           100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'PGC (Local)',   '31 Dec', '2017-05-03', '2026-04-30'),
    -- ... plus country subsidiaries (19 held before Q3 2025, two bought in Q4 2025, one in Q2 2026)
    ('00000000-0000-0000-0000-0000000000c1',  9, 'UK01',   'ClientCo UK Ltd',           'EU-SUB', 'Subsidiary',           'United Kingdom',  100, 0,  'Full consolidation', 'EMEA sub-group', 'GBP', 'FRS 102',       '31 Dec', '2014-04-01', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 10, 'IT01',   'ClientCo Italia S.r.l.',    'EU-SUB', 'Subsidiary',           'Italy',           100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'OIC (Local)',   '31 Dec', '2016-10-10', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 11, 'PL01',   'ClientCo Polska Sp. z o.o.','EU-SUB', 'Subsidiary',           'Poland',          100, 0,  'Full consolidation', 'EMEA sub-group', 'PLN', 'IFRS',          '31 Dec', '2017-02-20', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 12, 'SE01',   'ClientCo Sverige AB',       'EU-SUB', 'Subsidiary',           'Sweden',          100, 0,  'Full consolidation', 'EMEA sub-group', 'SEK', 'IFRS',          '31 Dec', '2018-05-14', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 13, 'BR01',   'ClientCo Brasil Ltda',      'US01',   'Subsidiary',           'Brazil',          90,  0,  'Full consolidation', 'Americas',       'BRL', 'IFRS',          '31 Dec', '2019-01-07', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 14, 'MX01',   'ClientCo México S.A. de C.V.','US01', 'Subsidiary',           'Mexico',          100, 0,  'Full consolidation', 'Americas',       'MXN', 'IFRS',          '31 Dec', '2019-06-03', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 15, 'CA01',   'ClientCo Canada Inc.',      'US01',   'Subsidiary',           'Canada',          100, 0,  'Full consolidation', 'Americas',       'CAD', 'IFRS',          '31 Dec', '2015-09-30', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 16, 'JP01',   'ClientCo Japan K.K.',       'US01',   'Subsidiary',           'Japan',           100, 0,  'Full consolidation', 'APAC sub-group', 'JPY', 'IFRS',          '31 Mar', '2020-04-01', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 17, 'SG01',   'ClientCo Singapore Pte Ltd','US01',   'Subsidiary',           'Singapore',       100, 0,  'Full consolidation', 'APAC sub-group', 'SGD', 'IFRS',          '31 Dec', '2018-08-21', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 18, 'AU01',   'ClientCo Australia Pty Ltd','US01',   'Subsidiary',           'Australia',       100, 0,  'Full consolidation', 'APAC sub-group', 'AUD', 'IFRS',          '30 Jun', '2017-11-02', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 19, 'ZA01',   'ClientCo South Africa (Pty) Ltd','EU-SUB','Subsidiary',       'South Africa',    74,  0,  'Full consolidation', 'EMEA sub-group', 'ZAR', 'IFRS',          '31 Dec', '2020-02-28', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 20, 'AE01',   'ClientCo Middle East FZE',  'EU-SUB', 'Subsidiary',           'United Arab Emirates',100,0, 'Full consolidation', 'EMEA sub-group', 'AED', 'IFRS',          '31 Dec', '2021-03-15', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 21, 'CH01',   'ClientCo Schweiz AG',       'EU-SUB', 'Subsidiary',           'Switzerland',     100, 0,  'Full consolidation', 'EMEA sub-group', 'CHF', 'IFRS',          '31 Dec', '2016-01-18', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 22, 'BE01',   'ClientCo Belgium NV',       'EU-SUB', 'Subsidiary',           'Belgium',         100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2019-10-01', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 23, 'AT01',   'ClientCo Austria GmbH',     'DE01',   'Subsidiary',           'Austria',         100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2020-07-01', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 24, 'IE01',   'ClientCo Ireland Ltd',      'UK01',   'Subsidiary',           'Ireland',         100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2021-09-09', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 25, 'PT01',   'ClientCo Portugal Lda',     'ES01',   'Subsidiary',           'Portugal',        100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2022-03-22', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 26, 'DK01',   'ClientCo Danmark ApS',      'SE01',   'Subsidiary',           'Denmark',         100, 0,  'Full consolidation', 'EMEA sub-group', 'DKK', 'IFRS',          '31 Dec', '2023-01-16', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 27, 'FI01',   'ClientCo Suomi Oy',         'SE01',   'Subsidiary',           'Finland',         100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2024-05-06', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 28, 'CZ01',   'ClientCo Česko s.r.o.',     'DE01',   'Subsidiary',           'Czech Republic',  100, 0,  'Full consolidation', 'EMEA sub-group', 'CZK', 'IFRS',          '31 Dec', '2025-10-14', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 29, 'TR01',   'ClientCo Türkiye A.Ş.',     'EU-SUB', 'Subsidiary',           'Turkey',          70,  0,  'Full consolidation', 'EMEA sub-group', 'TRY', 'IFRS',          '31 Dec', '2025-12-01', NULL),
    ('00000000-0000-0000-0000-0000000000c1', 30, 'NL02',   'ClientCo Logistics B.V.',   'EU-SUB', 'Subsidiary',           'Netherlands',     100, 0,  'Full consolidation', 'EMEA sub-group', 'EUR', 'IFRS',          '31 Dec', '2026-05-18', NULL),

    -- Meridian Capital Partners (one fund launched in Q1 2026)
    ('00000000-0000-0000-0000-0000000000c2',  1, 'MCP00',  'Meridian Capital Partners LLP','',    'Ultimate parent',      'United Kingdom',  100, 0,  'Full consolidation', 'Group',          'GBP', 'IFRS',          '31 Dec', '2009-01-01', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  2, 'MCP-UK', 'Meridian UK Holdings Ltd',  'MCP00',  'Intermediate holding', 'United Kingdom',  100, 0,  'Full consolidation', 'Group',          'GBP', 'IFRS',          '31 Dec', '2011-03-01', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  3, 'MCP-LU', 'Meridian Lux S.à r.l.',     'MCP00',  'Intermediate holding', 'Luxembourg',      100, 0,  'Full consolidation', 'Group',          'EUR', 'IFRS',          '31 Dec', '2012-06-15', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  4, 'MF1',    'Meridian Fund I LP',        'MCP-UK', 'Subsidiary',           'United Kingdom',  100, 0,  'Full consolidation', 'Funds',          'GBP', 'IFRS',          '31 Dec', '2013-02-01', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  5, 'MF2',    'Meridian Fund II LP',       'MCP-UK', 'Subsidiary',           'United Kingdom',  100, 0,  'Full consolidation', 'Funds',          'GBP', 'IFRS',          '31 Dec', '2016-04-01', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  6, 'MF3',    'Meridian Fund III SCSp',    'MCP-LU', 'Subsidiary',           'Luxembourg',      100, 0,  'Full consolidation', 'Funds',          'EUR', 'IFRS',          '31 Dec', '2019-09-01', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  7, 'MSPV1',  'Meridian Property SPV 1 Ltd','MF1',   'Subsidiary',           'United Kingdom',  100, 0,  'Full consolidation', 'Funds',          'GBP', 'IFRS',          '31 Dec', '2014-05-20', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  8, 'MSPV2',  'Meridian Property SPV 2 Ltd','MF2',   'Subsidiary',           'United Kingdom',  100, 0,  'Full consolidation', 'Funds',          'GBP', 'IFRS',          '31 Dec', '2017-08-11', NULL),
    ('00000000-0000-0000-0000-0000000000c2',  9, 'MSPV3',  'Meridian Infra SPV S.à r.l.','MF3',   'Subsidiary',           'Luxembourg',      100, 0,  'Full consolidation', 'Funds',          'EUR', 'IFRS',          '31 Dec', '2020-11-30', NULL),
    ('00000000-0000-0000-0000-0000000000c2', 10, 'MIE01',  'Meridian Ireland DAC',      'MCP-LU', 'Subsidiary',           'Ireland',         100, 0,  'Full consolidation', 'Group',          'EUR', 'IFRS',          '31 Dec', '2018-01-10', NULL),
    ('00000000-0000-0000-0000-0000000000c2', 11, 'MJV1',   'Meridian–Atlas Co-invest LP','MF2',   'Joint venture',        'United Kingdom',  50,  0,  'Equity method',      NULL,             'GBP', 'IFRS',          '31 Dec', '2021-06-01', NULL),
    ('00000000-0000-0000-0000-0000000000c2', 12, 'MF4',    'Meridian Fund IV SCSp',     'MCP-LU', 'Subsidiary',           'Luxembourg',      100, 0,  'Full consolidation', 'Funds',          'EUR', 'IFRS',          '31 Dec', '2026-02-02', NULL),

    -- Halcyon Foods Holding (onboarding)
    ('00000000-0000-0000-0000-0000000000c3',  1, 'HFH00',  'Halcyon Foods Holding Pte Ltd','',    'Ultimate parent',      'Singapore',       100, 0,  'Full consolidation', 'Group',          'SGD', 'IFRS',          '31 Dec', '2012-01-01', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  2, 'HF-SG',  'Halcyon Foods Singapore Pte Ltd','HFH00','Subsidiary',         'Singapore',       100, 0,  'Full consolidation', 'Group',          'SGD', 'IFRS',          '31 Dec', '2012-03-01', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  3, 'HF-MY',  'Halcyon Foods Malaysia Sdn Bhd','HFH00','Subsidiary',          'Malaysia',        100, 0,  'Full consolidation', 'Group',          'MYR', 'MFRS',          '31 Dec', '2014-07-15', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  4, 'HF-TH',  'Halcyon Foods (Thailand) Co Ltd','HFH00','Subsidiary',         'Thailand',        49,  0,  'Equity method',      NULL,             'THB', 'TFRS',          '31 Dec', '2016-02-01', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  5, 'HF-ID',  'PT Halcyon Pangan Indonesia','HFH00', 'Subsidiary',           'Indonesia',       95,  0,  'Full consolidation', 'Group',          'IDR', 'PSAK',          '31 Dec', '2017-10-09', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  6, 'HF-VN',  'Halcyon Foods Vietnam LLC', 'HF-SG',  'Subsidiary',           'Vietnam',         100, 0,  'Full consolidation', 'Group',          'VND', 'VAS',           '31 Dec', '2019-05-20', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  7, 'HF-PH',  'Halcyon Foods Philippines Inc.','HF-SG','Subsidiary',          'Philippines',     100, 0,  'Full consolidation', 'Group',          'PHP', 'PFRS',          '31 Dec', '2021-08-02', NULL),
    ('00000000-0000-0000-0000-0000000000c3',  8, 'HF-AU',  'Halcyon Foods Australia Pty Ltd','HFH00','Subsidiary',         'Australia',       100, 0,  'Full consolidation', 'Group',          'AUD', 'AASB',          '30 Jun', '2023-11-13', NULL)
),
periods AS (
  -- every seeded period that has no entities yet (never the app's working engagement)
  SELECT pd.tenant_id, pd.engagement_id, pd.period_end, COALESCE(pd.presentation_currency, 'USD') AS report_ccy
    FROM project_details pd
   WHERE pd.engagement_id <> '00000000-0000-0000-0000-000000000001'
     AND NOT EXISTS (SELECT 1 FROM legal_entity_master le WHERE le.engagement_id = pd.engagement_id)
),
rows AS (
  SELECT p.engagement_id, e.*, p.report_ccy,
         -- an entity sold on or before the period end is shown deconsolidated in that period
         (e.disposed IS NOT NULL AND e.disposed <= p.period_end) AS gone
    FROM periods p
    JOIN pool e ON e.tenant_id = p.tenant_id AND e.acquired <= p.period_end
)
INSERT INTO legal_entity_master
    (engagement_id, le_code, le_name, parent_code, entity_type, country,
     ownership_direct_pct, ownership_indirect_pct, ownership_total_pct, nci_pct, consolidation_pct,
     consolidation_method, consolidation_structure, local_currency, functional_currency, reporting_currency,
     classification, fiscal_year_end, primary_gaap, secondary_gaap, acquisition_date, disposal_date)
SELECT engagement_id, code,
       CASE WHEN gone THEN name || ' (disposed)' ELSE name END,
       NULLIF(parent, ''),
       CASE WHEN gone THEN 'Former subsidiary' ELSE entity_type END,
       country,
       CASE WHEN gone THEN 0 ELSE direct END,
       CASE WHEN gone THEN 0 ELSE indirect END,
       CASE WHEN gone THEN 0 ELSE direct + indirect END,
       CASE WHEN NOT gone AND method = 'Full consolidation' AND direct + indirect < 100 THEN 100 - (direct + indirect) END,
       CASE WHEN gone THEN NULL WHEN method = 'Equity method' THEN direct + indirect ELSE 100 END,
       CASE WHEN gone THEN 'Deconsolidated' ELSE method END,
       CASE WHEN gone THEN NULL ELSE structure END,
       ccy, ccy, report_ccy,
       CASE WHEN gone THEN NULL ELSE 'LCFC' END,
       fye, gaap,
       CASE WHEN gaap = 'IFRS' THEN NULL ELSE 'IFRS' END,
       acquired,
       CASE WHEN gone THEN disposed END
  FROM rows;
