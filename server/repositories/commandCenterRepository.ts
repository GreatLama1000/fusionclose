import type { Queryable } from '../db/pool';

/**
 * Data layer for the Command Center. Reads the entity master, configuration, trial balances and FSLI mapping and returns
 * raw facts (counts, depth, timestamps) aggregated in SQL. SQL only — statuses and percentages
 * are worked out in server/services/commandCenterService.ts.
 */

/** Stage 1 (Engagement Setup) facts for one period, straight from the database */
export type SetupFacts = {
  entityCount: number;
  /** entities with consolidation method "Deconsolidated" or a disposal date on/before today */
  deconsolidatedCount: number;
  /** distinct LE Names in engagement_config that still exist in legal_entity_master */
  configuredCount: number;
  /** entities with no parent */
  rootCount: number;
  /** LE Names of up to two top-level entities (enough to tell "exactly one" from "several") */
  rootNames: string[];
  /** depth of the deepest parent chain, 1 = only top-level entities, 0 = no entities */
  levels: number;
  /** latest updated_at across both tables, ISO timestamp */
  lastUpdatedAt: string | null;
  /** the period's row in project_details; null when the period id is unknown */
  project: {
    tenantName: string; duration: string; periodStatus: 'OPEN' | 'SOFT_CLOSED' | 'LOCKED';
    /** fingerprint of the stored logo; null when there is none */
    logoHash: string | null;
  } | null;
};

type Row = {
  entity_count: number; deconsolidated_count: number; configured_count: number; root_count: number;
  root_names: string[] | null; levels: number; last_updated_at: Date | null;
  tenant_name: string | null; duration: string | null; period_status: 'OPEN' | 'SOFT_CLOSED' | 'LOCKED' | null;
  logo_hash: string | null;
};

/* parent_code is guarded by an FK and a self-reference CHECK, and the service refuses cycles on write;
   the depth cap only stops a recursive walk if a legacy row ever forms a loop. */
const SETUP_FACTS_SQL = `
WITH RECURSIVE
  le AS (
    SELECT le_code, le_name, parent_code, consolidation_method, disposal_date, updated_at
      FROM legal_entity_master
     WHERE period_id = $1
  ),
  tree AS (
    SELECT le_code, 1 AS depth FROM le WHERE parent_code IS NULL
    UNION ALL
    SELECT c.le_code, t.depth + 1
      FROM le c JOIN tree t ON c.parent_code = t.le_code
     WHERE t.depth < 100
  ),
  cfg AS (
    SELECT DISTINCT c.le_name, c.updated_at
      FROM engagement_config c
     WHERE c.period_id = $1
       AND EXISTS (SELECT 1 FROM le WHERE le.le_name = c.le_name)
  )
SELECT
  (SELECT count(*)::int FROM le)                                                        AS entity_count,
  (SELECT count(*)::int FROM le
    WHERE consolidation_method = 'Deconsolidated'
       OR (disposal_date IS NOT NULL AND disposal_date <= current_date))               AS deconsolidated_count,
  (SELECT count(DISTINCT le_name)::int FROM cfg)                                        AS configured_count,
  (SELECT count(*)::int FROM le WHERE parent_code IS NULL)                              AS root_count,
  (SELECT array_agg(le_name ORDER BY le_code)
     FROM (SELECT le_name, le_code FROM le WHERE parent_code IS NULL ORDER BY le_code LIMIT 2) r) AS root_names,
  (SELECT COALESCE(max(depth), 0)::int FROM tree)                                       AS levels,
  GREATEST(
    (SELECT max(updated_at) FROM le),
    (SELECT max(updated_at) FROM engagement_config WHERE period_id = $1)
  )                                                                                     AS last_updated_at,
  pd.tenant_name, pd.duration, pd.period_status, left(md5(pd.logo), 12) AS logo_hash
FROM (SELECT 1) one
LEFT JOIN project_details pd ON pd.period_id = $1
`;

/** Stage 2 (Financial Data Layer) trial balance facts for one period, from trial_balance_master */
export type TrialBalanceFacts = {
  /** active entities of the period's master (not deconsolidated) — the ones expected to submit a TB */
  activeEntities: number;
  /** of those, how many have at least one trial balance */
  entitiesWithTb: number;
  /** trial balances filed in the period (any entity, any TB period) */
  tbCount: number;
  /** trial balances whose lines do not net to nil */
  outOfBalance: number;
  /** distinct TB periods filed, e.g. ['2026-07', '2026-08'] */
  tbPeriods: string[];
  /** latest upload, ISO timestamp */
  lastUploadedAt: string | null;
  /** the FSLI framework of the period's reporting framework; null when it has no hierarchy (e.g. Ind AS) */
  framework: 'US_GAAP' | 'IFRS' | null;
  /** distinct accounts in the period's trial balances */
  accounts: number;
  /** of those, how many are not mapped to a line item under that framework */
  unmappedAccounts: number;
};

type TbRow = {
  active_entities: number; entities_with_tb: number; tb_count: number; out_of_balance: number;
  tb_periods: string[] | null; last_uploaded_at: Date | null;
  framework: TrialBalanceFacts['framework']; accounts: number; unmapped_accounts: number;
};

const TB_FACTS_SQL = `
WITH
  active AS (
    SELECT le_code FROM legal_entity_master
     WHERE period_id = $1
       AND consolidation_method <> 'Deconsolidated'
       AND (disposal_date IS NULL OR disposal_date > current_date)
  ),
  tb AS (
    SELECT le_code, tb_period, is_balanced, updated_at, lines FROM trial_balance_master WHERE period_id = $1
  ),
  fw AS (
    SELECT CASE upper(replace(replace(reporting_framework, ' ', ''), '_', ''))
             WHEN 'IFRS' THEN 'IFRS' WHEN 'USGAAP' THEN 'US_GAAP' END AS framework
      FROM project_details WHERE period_id = $1
  ),
  account AS (
    SELECT DISTINCT l.line ->> 'lcoa' AS lcoa FROM tb CROSS JOIN LATERAL jsonb_array_elements(tb.lines) AS l (line)
  ),
  mapped AS (
    SELECT m.lcoa
      FROM fsli_mapping_details s
      JOIN fw ON fw.framework = s.framework
      JOIN coa_mapping_details m ON m.set_id = s.set_id AND m.le_code IS NULL
     WHERE s.period_id = $1
  )
SELECT
  (SELECT count(*)::int FROM active)                                                        AS active_entities,
  (SELECT count(DISTINCT tb.le_code)::int FROM tb JOIN active a ON a.le_code = tb.le_code) AS entities_with_tb,
  (SELECT count(*)::int FROM tb)                                                            AS tb_count,
  (SELECT count(*)::int FROM tb WHERE NOT is_balanced)                                      AS out_of_balance,
  (SELECT array_agg(DISTINCT tb_period ORDER BY tb_period) FROM tb)                         AS tb_periods,
  (SELECT max(updated_at) FROM tb)                                                          AS last_uploaded_at,
  (SELECT framework FROM fw)                                                                AS framework,
  (SELECT count(*)::int FROM account)                                                       AS accounts,
  (SELECT count(*)::int FROM account WHERE lcoa NOT IN (SELECT lcoa FROM mapped))           AS unmapped_accounts
`;

export class CommandCenterRepository {
  async trialBalanceFacts(db: Queryable, periodId: string): Promise<TrialBalanceFacts> {
    const { rows } = await db.query<TbRow>(TB_FACTS_SQL, [periodId]);
    const r = rows[0];
    return {
      activeEntities: r.active_entities,
      entitiesWithTb: r.entities_with_tb,
      tbCount: r.tb_count,
      outOfBalance: r.out_of_balance,
      tbPeriods: r.tb_periods ?? [],
      lastUploadedAt: r.last_uploaded_at ? r.last_uploaded_at.toISOString() : null,
      framework: r.framework,
      accounts: r.accounts,
      unmappedAccounts: r.unmapped_accounts,
    };
  }

  async setupFacts(db: Queryable, periodId: string): Promise<SetupFacts> {
    const { rows } = await db.query<Row>(SETUP_FACTS_SQL, [periodId]);
    const r = rows[0];
    return {
      entityCount: r.entity_count,
      deconsolidatedCount: r.deconsolidated_count,
      configuredCount: r.configured_count,
      rootCount: r.root_count,
      rootNames: r.root_names ?? [],
      levels: r.levels,
      lastUpdatedAt: r.last_updated_at ? r.last_updated_at.toISOString() : null,
      project: r.tenant_name && r.duration && r.period_status
        ? { tenantName: r.tenant_name, duration: r.duration, periodStatus: r.period_status, logoHash: r.logo_hash }
        : null,
    };
  }
}
