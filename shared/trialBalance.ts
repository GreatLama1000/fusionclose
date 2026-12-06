/**
 * Contract for the trial balance master (Financial Data Layer), shared by the browser (src/api, src/services)
 * and the server (server/). One trial balance per legal entity per TB period, scoped to a project period.
 */

/** one account line of a trial balance */
export type TrialBalanceLine = {
  /** Local Chart of Accounts code */
  lcoa: string;
  /** Local account description */
  description: string | null;
  /** Business unit */
  bu: string | null;
  /** net balance: positive = debit, negative = credit */
  amount: number;
};

/** a trial balance without its lines — what lists return */
export type TrialBalanceSummary = {
  tbId: string;
  periodId: string;
  leCode: string;
  /** 2026-07, 2026-Q3, 2026-H1, FY2026 */
  tbPeriod: string;
  lineCount: number;
  totalDebit: number;
  totalCredit: number;
  /** total debit − total credit */
  netAmount: number;
  /** the lines net to nil */
  isBalanced: boolean;
  sourceFile: string | null;
  uploadedBy: string | null;
  /** bumped each time the same entity + TB period is uploaded again */
  version: number;
  createdAt: string;
  updatedAt: string;
};

/** a trial balance with its lines */
export type TrialBalance = TrialBalanceSummary & { lines: TrialBalanceLine[] };

/**
 * Save request (create, or replace the existing TB for the same entity + TB period).
 * A line may give `amount`, or `debit` / `credit` instead (amount = debit − credit).
 */
export type SaveTrialBalanceInput = {
  leCode: string;
  tbPeriod: string;
  sourceFile?: string | null;
  uploadedBy?: string | null;
  lines: (Partial<TrialBalanceLine> & { debit?: number; credit?: number })[];
};
