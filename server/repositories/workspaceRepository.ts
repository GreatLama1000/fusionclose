import type { Queryable } from '../db/pool';

/**
 * Data layer for My Workspace: every client period in project_details with the number of
 * Legal Entity Master rows for its period_id — that count is the period's entity count, it is
 * not stored anywhere. SQL only — grouping and labels live in the service.
 */

export type ProjectPeriodRow = {
  tenantId: string;
  tenantName: string;
  reportingFramework: string | null;
  presentationCurrency: string | null;
  fiscalYearEnd: string | null;
  projectStatus: 'ONBOARDING' | 'ACTIVE' | 'ARCHIVED';
  periodId: string;
  duration: string;
  periodStart: string;
  periodEnd: string;
  periodStatus: 'OPEN' | 'SOFT_CLOSED' | 'LOCKED';
  lockedAt: string | null;
  lockedBy: string | null;
  signOffStatus: 'SIGNED' | 'AUDITED' | null;
  /** rows in legal_entity_master with this period_id */
  entityCount: number;
  /** short fingerprint of the stored logo (changes when the logo does); null when there is none */
  logoHash: string | null;
};

/** a stored logo, ready to send */
export type LogoFile = { mime: string; data: Buffer };

type Row = {
  tenant_id: string; tenant_name: string; reporting_framework: string | null; presentation_currency: string | null;
  fiscal_year_end: string | null; project_status: ProjectPeriodRow['projectStatus']; period_id: string;
  duration: string; period_start: string; period_end: string;
  period_status: ProjectPeriodRow['periodStatus']; locked_at: Date | null; locked_by: string | null;
  sign_off_status: ProjectPeriodRow['signOffStatus']; entity_count: number; logo_hash: string | null;
};

const LIST_SQL = `
SELECT pd.tenant_id, pd.tenant_name, pd.reporting_framework, pd.presentation_currency, pd.fiscal_year_end,
       pd.project_status, pd.period_id, pd.duration, pd.period_start, pd.period_end,
       pd.period_status, pd.locked_at, pd.locked_by, pd.sign_off_status,
       COALESCE(le.n, 0)::int AS entity_count,
       left(md5(pd.logo), 12) AS logo_hash   -- the image itself is fetched separately (getLogo)
  FROM project_details pd
  LEFT JOIN (SELECT period_id, count(*) AS n FROM legal_entity_master GROUP BY period_id) le
         ON le.period_id = pd.period_id
 ORDER BY lower(pd.tenant_name), pd.tenant_id, pd.period_end DESC, pd.period_start DESC
`;

export class WorkspaceRepository {
  /** all client periods, grouped by client (tenant name order), newest period first within a client */
  async listProjectPeriods(db: Queryable): Promise<ProjectPeriodRow[]> {
    const { rows } = await db.query<Row>(LIST_SQL);
    return rows.map((r) => ({
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      reportingFramework: r.reporting_framework,
      presentationCurrency: r.presentation_currency,
      fiscalYearEnd: r.fiscal_year_end,
      projectStatus: r.project_status,
      periodId: r.period_id,
      duration: r.duration,
      periodStart: r.period_start,
      periodEnd: r.period_end,
      periodStatus: r.period_status,
      lockedAt: r.locked_at ? r.locked_at.toISOString() : null,
      lockedBy: r.locked_by,
      signOffStatus: r.sign_off_status,
      entityCount: r.entity_count,
      logoHash: r.logo_hash,
    }));
  }

  /** the logo stored on a period's project_details row, or null */
  async getLogo(db: Queryable, periodId: string): Promise<LogoFile | null> {
    const { rows } = await db.query<{ logo: Buffer | null; logo_mime: string | null }>(
      'SELECT logo, logo_mime FROM project_details WHERE period_id = $1',
      [periodId],
    );
    const r = rows[0];
    return r?.logo && r.logo_mime ? { mime: r.logo_mime, data: r.logo } : null;
  }
}
