import { useEffect, useMemo, useState } from 'react';
import type { WorkspacePeriod, WorkspaceTenant } from '../../shared/workspace';
import { workspaceApi } from '../api/workspaceClient';

/**
 * Service layer for My Workspace. Loads clients and their periods through the API client and
 * turns them into what the cards show (summary line, lock text, notes, logo slot).
 */

/** a closed period row on a card; `key` is its period_id */
export type PeriodCard = { key: string; label: string; lock: string; note: string };

/** one client card */
export type TenantCard = {
  key: string;
  name: string;
  /** ImageSlot id — the placeholder shown when no logo is stored */
  logo: string;
  /** the client logo stored in project_details, or null */
  logoUrl: string | null;
  /** e.g. "8 entities · Q3 2026 open" */
  meta: string;
  /** period_id of the client's latest period — selected by "Switch" / "Open Command Center" */
  currentPeriodId: string | null;
  /** the client whose current period is the one the app is working on */
  active: boolean;
  periods: PeriodCard[];
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "24 Apr 2026", in the viewer's time zone */
const showDate = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** count of Legal Entity Master rows for the period */
const entities = (n: number) => (n === 0 ? 'No entities yet' : `${n} entit${n === 1 ? 'y' : 'ies'}`);

/** ImageSlot ids follow the client's first word: "ClientCo Industries Group" → tenant-logo-clientco */
export const logoKey = (tenantName: string) =>
  `tenant-logo-${(tenantName.trim().split(/\s+/)[0] ?? 'client').toLowerCase().replace(/[^a-z0-9]/g, '')}`;

const STATUS_WORD: Record<WorkspacePeriod['status'], string> = { OPEN: 'open', SOFT_CLOSED: 'soft-closed', LOCKED: 'locked' };

/** card summary: "8 entities · Q3 2026 open", "12 entities · Q2 2026 locked", "8 entities · onboarding" */
export function tenantMeta(t: WorkspaceTenant): string {
  const c = t.current;
  if (!c) return t.projectStatus === 'ONBOARDING' ? 'Onboarding' : 'No periods yet';
  if (t.projectStatus === 'ONBOARDING') return `${entities(c.entityCount)} · onboarding`;
  return `${entities(c.entityCount)} · ${c.label} ${STATUS_WORD[c.status]}`;
}

/** "Locked 24 Apr 2026" */
export const lockText = (p: WorkspacePeriod) => (p.lockedAt ? `Locked ${showDate(p.lockedAt)}` : 'Locked');

/** "Signed · IFRS · 30 entities" */
export function periodNote(p: WorkspacePeriod, framework: string | null): string {
  const signed = p.signOff === 'AUDITED' ? 'Audited' : p.signOff === 'SIGNED' ? 'Signed' : 'Closed';
  return [signed, framework, entities(p.entityCount)].filter(Boolean).join(' · ');
}

export function toTenantCards(tenants: WorkspaceTenant[], activePeriodId: string): TenantCard[] {
  return tenants.map((t) => ({
    key: t.tenantId,
    name: t.tenantName,
    logo: logoKey(t.tenantName),
    logoUrl: t.logoUrl,
    meta: tenantMeta(t),
    currentPeriodId: t.current?.periodId ?? null,
    active: t.current?.periodId === activePeriodId,
    periods: t.closedPeriods.map((p) => ({
      key: p.periodId,
      label: p.label,
      lock: lockText(p),
      note: periodNote(p, t.reportingFramework),
    })),
  }));
}

export type WorkspaceState = { tenants: TenantCard[]; loading: boolean; error: string | null };

/** loads the clients once per mount; `active` follows the period the app is working on */
export function useWorkspaceTenants(activePeriodId: string): WorkspaceState {
  const [state, setState] = useState<{ list: WorkspaceTenant[]; loading: boolean; error: string | null }>({
    list: [], loading: true, error: null,
  });
  useEffect(() => {
    const ctrl = new AbortController();
    workspaceApi
      .listTenants(ctrl.signal)
      .then((list) => setState({ list, loading: false, error: null }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setState({ list: [], loading: false, error: e instanceof Error ? e.message : 'Could not load clients' });
      });
    return () => ctrl.abort();
  }, []);
  const tenants = useMemo(() => toTenantCards(state.list, activePeriodId), [state.list, activePeriodId]);
  return { tenants, loading: state.loading, error: state.error };
}
