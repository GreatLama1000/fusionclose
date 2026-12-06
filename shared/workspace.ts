/**
 * Contract for My Workspace, shared by the browser (src/services) and the server (server/).
 * Built from project_details (one row per client period); entity counts come from legal_entity_master.
 */

export type PeriodStatus = 'OPEN' | 'SOFT_CLOSED' | 'LOCKED';

export type WorkspacePeriod = {
  /** project_details.period_id — legal_entity_master and engagement_config rows hang off it */
  periodId: string;
  /** 2026-Q3, 2026-H1, FY2025, 2026-09 … */
  duration: string;
  /** display form of the duration: Q3 2026, H1 2026, FY 2025, Sep 2026 … */
  label: string;
  /** ISO yyyy-mm-dd */
  periodStart: string;
  periodEnd: string;
  status: PeriodStatus;
  lockedAt: string | null;
  lockedBy: string | null;
  signOff: 'SIGNED' | 'AUDITED' | null;
  /** Legal Entity Master rows for this period */
  entityCount: number;
};

export type WorkspaceTenant = {
  tenantId: string;
  tenantName: string;
  projectStatus: 'ONBOARDING' | 'ACTIVE' | 'ARCHIVED';
  reportingFramework: string | null;
  presentationCurrency: string | null;
  fiscalYearEnd: string | null;
  /** URL of the client logo stored in project_details; null when none is stored */
  logoUrl: string | null;
  /** the latest period, whatever its status */
  current: WorkspacePeriod | null;
  /** earlier periods that are locked, newest first */
  closedPeriods: WorkspacePeriod[];
};
