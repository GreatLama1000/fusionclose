/**
 * Contract for the Command Center summary, shared by the browser (src/services) and the server (server/).
 * Everything here is derived from the database tables — nothing is stored separately.
 */

export type SetupPartStatus = 'Not started' | 'In progress' | 'Complete';

/** Stage 2 (Financial Data Layer): trial balances filed for the period, from trial_balance_master */
export type TrialBalanceStageSummary = {
  /** active entities (not deconsolidated) that have at least one trial balance */
  entitiesWithTb: number;
  /** active entities of the period — the ones expected to submit */
  activeEntities: number;
  /** trial balances filed (any entity, any TB period) */
  tbCount: number;
  /** trial balances whose lines do not net to nil */
  outOfBalance: number;
  /** distinct TB periods filed, oldest first, e.g. ['2026-07', '2026-08'] */
  tbPeriods: string[];
  /** the most recent TB period filed */
  latestTbPeriod: { key: string; label: string } | null;
  /** latest upload, ISO timestamp */
  lastUploadedAt: string | null;
  /** entities with a TB / active entities, 0–100 */
  coveragePct: number;
  /** Complete once every active entity has a TB and none is out of balance */
  status: SetupPartStatus;
  /** FSLI mapping under the period's reporting framework; null with no accounts or no such hierarchy */
  fsli: { framework: 'US_GAAP' | 'IFRS'; accounts: number; unmapped: number } | null;
  /** trial balances out of balance + active entities without one; null when there is nothing to check */
  blockers: number | null;
};

export type EngagementSetupSummary = {
  periodId: string;
  /** the client's name from project_details (falls back to the single top-level entity's LE Name) */
  tenantName: string | null;
  entities: {
    total: number;
    /** entities still in the group (not deconsolidated / disposed) */
    active: number;
    deconsolidated: number;
  };
  config: {
    /** entities of the master that have a saved Engagement Configuration */
    configured: number;
    /** entities that need one — every entity in the master */
    total: number;
    status: SetupPartStatus;
  };
  orgChart: {
    /** top-level entities; a finished structure has exactly one (the ultimate parent) */
    roots: number;
    /** depth of the hierarchy, 1 = only top-level entities */
    levels: number;
    status: 'Not started' | 'Generated' | 'Needs review';
  };
  /** 0–100: master loaded, configuration coverage and org chart, one third each */
  completionPct: number;
  status: 'Not started' | 'In progress' | 'Done';
  /** latest change to either table, ISO timestamp */
  lastUpdatedAt: string | null;
  /** the period itself, from project_details; null when the period id is unknown */
  period: {
    /** 2026-Q3 */
    duration: string;
    /** Q3 2026 */
    label: string;
    status: 'OPEN' | 'SOFT_CLOSED' | 'LOCKED';
    /** URL of the client logo stored in project_details; null when none is stored */
    logoUrl: string | null;
  } | null;
  /** Stage 2: the period's trial balances */
  trialBalances: TrialBalanceStageSummary;
};
