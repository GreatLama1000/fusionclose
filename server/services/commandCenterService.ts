import type { EngagementSetupSummary, SetupPartStatus, TrialBalanceStageSummary } from '../../shared/commandCenter';
import { pool } from '../db/pool';
import { translateDbError } from '../errors';
import { CommandCenterRepository, SetupFacts, TrialBalanceFacts } from '../repositories/commandCenterRepository';
import { durationLabel, logoUrl } from './workspaceService';

/**
 * Business logic for the Command Center. All database access goes through CommandCenterRepository,
 * which returns raw facts; this service turns them into statuses, completion % and the summary contract.
 */

/** Engagement Configuration is complete once every entity in the master has one */
function configStatus(configured: number, total: number): SetupPartStatus {
  if (total === 0 || configured === 0) return 'Not started';
  return configured >= total ? 'Complete' : 'In progress';
}

/** a finished structure has exactly one top-level entity — the ultimate parent */
function orgChartStatus(total: number, roots: number): EngagementSetupSummary['orgChart']['status'] {
  if (total === 0) return 'Not started';
  return roots === 1 ? 'Generated' : 'Needs review';
}

/** master loaded, configuration coverage and org chart count one third each */
function completion(f: SetupFacts, org: EngagementSetupSummary['orgChart']['status']): number {
  const parts = [
    f.entityCount > 0 ? 1 : 0,
    f.entityCount ? Math.min(1, f.configuredCount / f.entityCount) : 0,
    org === 'Generated' ? 1 : 0,
  ];
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
}

/**
 * Stage 2 trial balances: every active entity should submit one; the stage is complete once all have
 * and none is out of balance. Coverage % = entities with a TB / active entities.
 */
export function toTrialBalanceSummary(t: TrialBalanceFacts): TrialBalanceStageSummary {
  const coveragePct = t.activeEntities ? Math.round((t.entitiesWithTb / t.activeEntities) * 100) : 0;
  const status: SetupPartStatus =
    t.tbCount === 0 ? 'Not started'
      : t.entitiesWithTb >= t.activeEntities && t.outOfBalance === 0 ? 'Complete'
        : 'In progress';
  const latest = t.tbPeriods.length ? t.tbPeriods[t.tbPeriods.length - 1] : null;
  return {
    entitiesWithTb: t.entitiesWithTb,
    activeEntities: t.activeEntities,
    tbCount: t.tbCount,
    outOfBalance: t.outOfBalance,
    tbPeriods: t.tbPeriods,
    latestTbPeriod: latest ? { key: latest, label: durationLabel(latest) } : null,
    lastUploadedAt: t.lastUploadedAt,
    coveragePct,
    status,
    fsli: t.framework && t.accounts ? { framework: t.framework, accounts: t.accounts, unmapped: t.unmappedAccounts } : null,
    blockers: t.activeEntities || t.tbCount ? t.outOfBalance + Math.max(0, t.activeEntities - t.entitiesWithTb) : null,
  };
}

export function toSetupSummary(periodId: string, f: SetupFacts, t: TrialBalanceFacts): EngagementSetupSummary {
  const org = orgChartStatus(f.entityCount, f.rootCount);
  const completionPct = completion(f, org);
  return {
    periodId,
    tenantName: f.project?.tenantName ?? (f.rootCount === 1 ? f.rootNames[0] ?? null : null),
    entities: {
      total: f.entityCount,
      active: f.entityCount - f.deconsolidatedCount,
      deconsolidated: f.deconsolidatedCount,
    },
    config: {
      configured: f.configuredCount,
      total: f.entityCount,
      status: configStatus(f.configuredCount, f.entityCount),
    },
    orgChart: { roots: f.rootCount, levels: f.levels, status: org },
    completionPct,
    status: completionPct >= 100 ? 'Done' : completionPct === 0 ? 'Not started' : 'In progress',
    lastUpdatedAt: f.lastUpdatedAt,
    period: f.project
      ? {
          duration: f.project.duration, label: durationLabel(f.project.duration), status: f.project.periodStatus,
          logoUrl: logoUrl(periodId, f.project.logoHash),
        }
      : null,
    trialBalances: toTrialBalanceSummary(t),
  };
}

export class CommandCenterService {
  constructor(private readonly repo = new CommandCenterRepository()) {}

  /** everything the Command Center shows for one project period */
  async setupSummary(periodId: string): Promise<EngagementSetupSummary> {
    try {
      const [setup, tbs] = await Promise.all([
        this.repo.setupFacts(pool, periodId),
        this.repo.trialBalanceFacts(pool, periodId),
      ]);
      return toSetupSummary(periodId, setup, tbs);
    } catch (e) {
      throw translateDbError(e);
    }
  }
}
