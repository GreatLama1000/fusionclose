import { useCallback, useEffect, useState } from 'react';
import type { TrialBalanceSummary } from '../../shared/trialBalance';
import { trialBalanceApi } from '../api/trialBalanceClient';

/**
 * Service layer for trial balances in the Financial Data Layer. Screens ask this module for what to
 * show; it talks to the API client and turns raw records into display values.
 */

export type TrialBalancesState = {
  rows: TrialBalanceSummary[];
  loading: boolean;
  error: string | null;
  /** load again (after a save or delete) */
  reload: () => void;
};

/** the selected period's trial balances (no lines); reloads when the period changes */
export function useTrialBalances(periodId: string, filter: { leCode?: string; tbPeriod?: string } = {}): TrialBalancesState {
  const [state, setState] = useState<Omit<TrialBalancesState, 'reload'>>({ rows: [], loading: true, error: null });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const { leCode, tbPeriod } = filter;

  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    trialBalanceApi
      .list(periodId, { leCode, tbPeriod }, ctrl.signal)
      .then((rows) => setState({ rows, loading: false, error: null }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setState({ rows: [], loading: false, error: e instanceof Error ? e.message : 'Could not load trial balances' });
      });
    return () => ctrl.abort();
  }, [periodId, leCode, tbPeriod, tick]);

  return { ...state, reload };
}

/** accounting style: 1,234.00 for debits, (1,234.00) for credits, — for nil */
export const formatAmount = (n: number) =>
  n === 0 ? '—' : n < 0
    ? `(${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
    : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 2026-Q3 → Q3 2026, FY2026 → FY 2026, 2026-07 → Jul 2026 */
export function tbPeriodLabel(p: string): string {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-([QH][1-4])$/.exec(p))) return `${m[2]} ${m[1]}`;
  if ((m = /^FY(\d{4})$/.exec(p))) return `FY ${m[1]}`;
  if ((m = /^(\d{4})-(\d{2})$/.exec(p))) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return p;
}

/** "Balanced" or "Out of balance by 1,250.00" */
export const balanceText = (t: TrialBalanceSummary) =>
  t.isBalanced ? 'Balanced' : `Out of balance by ${formatAmount(Math.abs(t.netAmount)).replace(/[()]/g, '')}`;
