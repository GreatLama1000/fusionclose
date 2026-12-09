import type { SaveTrialBalanceInput, TenantPeriod, TrialBalance, TrialBalanceSummary } from '../../shared/trialBalance';
import { request } from './engagementSetupClient';

/** HTTP client for the trial balance master (server/services/trialBalanceService.ts). */

const base = (periodId: string) => `/periods/${encodeURIComponent(periodId)}/trial-balances`;

export const trialBalanceApi = {
  /** a period's trial balances without their lines; optionally one entity and / or TB period */
  list: (periodId: string, filter: { leCode?: string; tbPeriod?: string } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (filter.leCode) q.set('leCode', filter.leCode);
    if (filter.tbPeriod) q.set('tbPeriod', filter.tbPeriod);
    const qs = q.toString();
    return request<TrialBalanceSummary[]>(`${base(periodId)}${qs ? `?${qs}` : ''}`, { signal });
  },
  /** a period's trial balances with every line — what the Trial Balance grid shows */
  listWithLines: (periodId: string, signal?: AbortSignal) =>
    request<TrialBalance[]>(`${base(periodId)}?include=lines`, { signal }),
  /** every project period of this period's tenant, newest first */
  tenantPeriods: (periodId: string, signal?: AbortSignal) =>
    request<TenantPeriod[]>(`/periods/${encodeURIComponent(periodId)}/tenant-periods`, { signal }),
  /** one trial balance with its lines */
  get: (periodId: string, tbId: string, signal?: AbortSignal) =>
    request<TrialBalance>(`${base(periodId)}/${encodeURIComponent(tbId)}`, { signal }),
  /** create the entity's TB for the TB period, or replace it */
  save: (periodId: string, input: SaveTrialBalanceInput) =>
    request<TrialBalance>(base(periodId), { method: 'PUT', body: input }),
  remove: (periodId: string, tbId: string) =>
    request<void>(`${base(periodId)}/${encodeURIComponent(tbId)}`, { method: 'DELETE' }),
};
