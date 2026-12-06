import type { WorkspacePeriod, WorkspaceTenant } from '../../shared/workspace';
import { pool } from '../db/pool';
import { notFound, translateDbError } from '../errors';
import { LogoFile, ProjectPeriodRow, WorkspaceRepository } from '../repositories/workspaceRepository';

/**
 * Business logic for My Workspace. Reads client periods through WorkspaceRepository and shapes
 * them into one entry per client: its latest period plus the earlier periods that are closed.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];

/** duration key -> label: 2026-Q3 → Q3 2026, FY2025 → FY 2025, 2026-09 → Sep 2026, 2026-02..2026-04 → Feb–Apr 2026 */
export function durationLabel(duration: string): string {
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-([QH][1-4])$/.exec(duration))) return `${m[2]} ${m[1]}`;
  if ((m = /^FY(\d{4})$/.exec(duration))) return `FY ${m[1]}`;
  if ((m = /^(\d{4})-(\d{2})$/.exec(duration))) return `${mon(duration)} ${m[1]}`;
  if ((m = /^(\d{4}-\d{2})\.\.(\d{4}-\d{2})$/.exec(duration))) {
    const [a, b] = [m[1], m[2]];
    return a.slice(0, 4) === b.slice(0, 4)
      ? `${mon(a)}–${mon(b)} ${b.slice(0, 4)}`
      : `${mon(a)} ${a.slice(0, 4)}–${mon(b)} ${b.slice(0, 4)}`;
  }
  return duration;
}

/** URL of a period's stored logo; the fingerprint makes the URL change whenever the logo does */
export const logoUrl = (periodId: string, hash: string | null) =>
  hash ? `/api/v1/periods/${encodeURIComponent(periodId)}/logo?v=${hash}` : null;

function toPeriod(r: ProjectPeriodRow): WorkspacePeriod {
  return {
    periodId: r.periodId,
    duration: r.duration,
    label: durationLabel(r.duration),
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    status: r.periodStatus,
    lockedAt: r.lockedAt,
    lockedBy: r.lockedBy,
    signOff: r.signOffStatus,
    entityCount: r.entityCount,
  };
}

/** rows arrive grouped by client, newest period first (see the repository's ORDER BY) */
export function toTenants(rows: ProjectPeriodRow[]): WorkspaceTenant[] {
  const byTenant = new Map<string, ProjectPeriodRow[]>();
  rows.forEach((r) => {
    const list = byTenant.get(r.tenantId);
    if (list) list.push(r);
    else byTenant.set(r.tenantId, [r]);
  });

  return [...byTenant.values()].map((periods) => {
    const [latest, ...earlier] = periods;
    return {
      tenantId: latest.tenantId,
      tenantName: latest.tenantName,
      projectStatus: latest.projectStatus,
      reportingFramework: latest.reportingFramework,
      presentationCurrency: latest.presentationCurrency,
      fiscalYearEnd: latest.fiscalYearEnd,
      // the client's logo as stored on its latest period
      logoUrl: logoUrl(latest.periodId, latest.logoHash),
      current: toPeriod(latest),
      closedPeriods: earlier.filter((p) => p.periodStatus === 'LOCKED').map(toPeriod),
    };
  });
}

export class WorkspaceService {
  constructor(private readonly repo = new WorkspaceRepository()) {}

  async listTenants(): Promise<WorkspaceTenant[]> {
    try {
      return toTenants(await this.repo.listProjectPeriods(pool));
    } catch (e) {
      throw translateDbError(e);
    }
  }

  /** the logo stored for a period's client */
  async getLogo(periodId: string): Promise<LogoFile> {
    try {
      const logo = await this.repo.getLogo(pool, periodId);
      if (!logo) throw notFound('This period has no logo');
      return logo;
    } catch (e) {
      throw translateDbError(e);
    }
  }
}
