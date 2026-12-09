import { entityNotFound, TenantPeriod, TrialBalance, TrialBalanceLine, TrialBalanceSummary } from '../../shared/trialBalance';
import { pool, withTransaction } from '../db/pool';
import { badRequest, conflict, notFound, translateDbError } from '../errors';
import { LegalEntityRepository } from '../repositories/legalEntityRepository';
import { TrialBalanceRepository } from '../repositories/trialBalanceRepository';

/**
 * Business rules for the trial balance master (Financial Data Layer). All DB access goes through the
 * repositories. A save validates the lines, works out the totals and creates or replaces the TB for that
 * entity + TB period; locked project periods are read-only.
 */

const MAX_LINES = 100_000;
const TB_PERIOD = /^(\d{4}-(0[1-9]|1[0-2])|\d{4}-Q[1-4]|\d{4}-H[12]|FY\d{4})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** every ISO 4217 currency code */
const CURRENCIES = new Set((Intl as unknown as { supportedValuesOf: (key: 'currency') => string[] }).supportedValuesOf('currency'));
/** amounts are kept to the cent */
const cents = (n: number) => Math.round(n * 100) / 100;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function optText(o: Record<string, unknown>, k: string, max: number, where: string): string | null {
  const v = o[k];
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw badRequest(`${where}: ${k} must be text`);
  const t = v.trim();
  if (t.length > max) throw badRequest(`${where}: ${k} must be at most ${max} characters`);
  return t || null;
}

function optNumber(o: Record<string, unknown>, k: string, where: string): number | null {
  const v = o[k];
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw badRequest(`${where}: ${k} must be a number`);
  return v;
}

/** one line of the request -> a clean TB line (amount = debit − credit when those are given instead) */
function parseLine(raw: unknown, i: number): TrialBalanceLine {
  const where = `line ${i + 1}`;
  if (!isObj(raw)) throw badRequest(`${where} must be an object`);
  const lcoa = optText(raw, 'lcoa', 40, where);
  if (!lcoa) throw badRequest(`${where}: lcoa (local account code) is required`);

  const amount = optNumber(raw, 'amount', where);
  const debit = optNumber(raw, 'debit', where);
  const credit = optNumber(raw, 'credit', where);
  if (amount !== null && (debit !== null || credit !== null)) {
    throw badRequest(`${where}: give either amount, or debit / credit — not both`);
  }
  if ((debit !== null && debit < 0) || (credit !== null && credit < 0)) {
    throw badRequest(`${where}: debit and credit must not be negative`);
  }
  const net = amount ?? (debit !== null || credit !== null ? (debit ?? 0) - (credit ?? 0) : null);
  if (net === null) throw badRequest(`${where}: an amount (or debit / credit) is required`);

  const currency = optText(raw, 'currency', 3, where)?.toUpperCase() ?? null;
  if (currency && !CURRENCIES.has(currency)) throw badRequest(`${where}: “${currency}” is not a currency code`);

  return {
    lcoa,
    description: optText(raw, 'description', 200, where),
    bu: optText(raw, 'bu', 100, where),
    currency,
    amount: cents(net),
  };
}

/** debit / credit totals of a set of lines; a TB is balanced when it nets to nil */
export function totals(lines: TrialBalanceLine[]) {
  let debit = 0;
  let credit = 0;
  lines.forEach((l) => { if (l.amount >= 0) debit += l.amount; else credit -= l.amount; });
  const totalDebit = cents(debit);
  const totalCredit = cents(credit);
  const netAmount = cents(totalDebit - totalCredit);
  return { totalDebit, totalCredit, netAmount, isBalanced: netAmount === 0 };
}

export class TrialBalanceService {
  constructor(
    private readonly repo = new TrialBalanceRepository(),
    private readonly entities = new LegalEntityRepository(),
  ) {}

  /** a period's trial balances (lines only when asked for), optionally for one entity and / or TB period */
  async list(periodId: string, filter: { leCode?: string; tbPeriod?: string } = {}, withLines = false): Promise<TrialBalanceSummary[] | TrialBalance[]> {
    try {
      return withLines ? await this.repo.listWithLines(pool, periodId, filter) : await this.repo.list(pool, periodId, filter);
    } catch (e) {
      throw translateDbError(e);
    }
  }

  /** the periods of this period's tenant, itself included */
  async tenantPeriods(periodId: string): Promise<TenantPeriod[]> {
    try {
      const periods = await this.repo.tenantPeriods(pool, periodId);
      if (!periods.length) throw notFound('Project period not found');
      return periods;
    } catch (e) {
      throw translateDbError(e);
    }
  }

  async get(periodId: string, tbId: string): Promise<TrialBalance> {
    if (!UUID.test(tbId)) throw badRequest('Trial balance id must be a UUID');
    try {
      const tb = await this.repo.get(pool, periodId, tbId);
      if (!tb) throw notFound('Trial balance not found');
      return tb;
    } catch (e) {
      throw translateDbError(e);
    }
  }

  /** create the entity's TB for the TB period, or replace it (its version goes up) */
  async save(periodId: string, body: unknown): Promise<TrialBalance> {
    if (!isObj(body)) throw badRequest('Body must be a JSON object');
    const leCode = optText(body, 'leCode', 40, 'request');
    if (!leCode) throw badRequest('leCode is required');
    const tbPeriod = optText(body, 'tbPeriod', 10, 'request');
    if (!tbPeriod || !TB_PERIOD.test(tbPeriod)) {
      throw badRequest('tbPeriod must look like 2026-07, 2026-Q3, 2026-H1 or FY2026');
    }
    if (!Array.isArray(body.lines) || body.lines.length === 0) throw badRequest('lines must list at least one account');
    if (body.lines.length > MAX_LINES) throw badRequest(`At most ${MAX_LINES.toLocaleString('en-US')} lines per trial balance`);

    const lines = body.lines.map(parseLine);
    // one balance per account per business unit
    const seen = new Set<string>();
    lines.forEach((l, i) => {
      const k = `${l.lcoa.toLowerCase()}|${(l.bu ?? '').toLowerCase()}`;
      if (seen.has(k)) throw badRequest(`line ${i + 1}: account ${l.lcoa}${l.bu ? ` / ${l.bu}` : ''} appears more than once`);
      seen.add(k);
    });

    try {
      return await withTransaction(async (tx) => {
        const status = await this.repo.periodStatus(tx, periodId);
        if (!status) throw notFound('Project period not found');
        if (status === 'LOCKED') throw conflict('This period is locked — its trial balances cannot be changed');
        if (!(await this.entities.findByCode(tx, periodId, leCode))) {
          throw badRequest(entityNotFound(leCode, lines.map((l) => l.description)));
        }
        return this.repo.upsert(tx, periodId, {
          leCode,
          tbPeriod,
          lines,
          ...totals(lines),
          sourceFile: optText(body, 'sourceFile', 255, 'request'),
          uploadedBy: optText(body, 'uploadedBy', 120, 'request'),
        });
      });
    } catch (e) {
      throw translateDbError(e);
    }
  }

  async remove(periodId: string, tbId: string): Promise<void> {
    if (!UUID.test(tbId)) throw badRequest('Trial balance id must be a UUID');
    try {
      await withTransaction(async (tx) => {
        const status = await this.repo.periodStatus(tx, periodId);
        if (status === 'LOCKED') throw conflict('This period is locked — its trial balances cannot be changed');
        if (!(await this.repo.delete(tx, periodId, tbId))) throw notFound('Trial balance not found');
      });
    } catch (e) {
      throw translateDbError(e);
    }
  }
}
