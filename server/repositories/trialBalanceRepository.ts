import type { TenantPeriod, TrialBalance, TrialBalanceLine, TrialBalanceSummary } from '../../shared/trialBalance';
import type { Queryable } from '../db/pool';

/**
 * Data layer for `trial_balance_master`: one row per entity per TB period, account lines in jsonb.
 * SQL only — validation and totals live in server/services/trialBalanceService.ts.
 */

type Row = {
  tb_id: string; period_id: string; le_code: string; tb_period: string; line_count: number;
  total_debit: string; total_credit: string; net_amount: string; is_balanced: boolean;
  source_file: string | null; uploaded_by: string | null; version: number; created_at: Date; updated_at: Date;
  lines?: TrialBalanceLine[];
};

/** everything but the lines — lists never read the jsonb */
const SUMMARY_COLS = `tb_id, period_id, le_code, tb_period, line_count, total_debit, total_credit, net_amount,
  is_balanced, source_file, uploaded_by, version, created_at, updated_at`;

const toSummary = (r: Row): TrialBalanceSummary => ({
  tbId: r.tb_id,
  periodId: r.period_id,
  leCode: r.le_code,
  tbPeriod: r.tb_period,
  lineCount: r.line_count,
  totalDebit: Number(r.total_debit),
  totalCredit: Number(r.total_credit),
  netAmount: Number(r.net_amount),
  isBalanced: r.is_balanced,
  sourceFile: r.source_file,
  uploadedBy: r.uploaded_by,
  version: r.version,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

const toTrialBalance = (r: Row): TrialBalance => ({ ...toSummary(r), lines: r.lines ?? [] });

/** what the service writes: the lines plus the totals it worked out */
export type TrialBalanceWrite = {
  leCode: string;
  tbPeriod: string;
  lines: TrialBalanceLine[];
  totalDebit: number;
  totalCredit: number;
  netAmount: number;
  isBalanced: boolean;
  sourceFile: string | null;
  uploadedBy: string | null;
};

export class TrialBalanceRepository {
  /** a period's trial balances, newest TB period first, then by entity */
  async list(db: Queryable, periodId: string, filter: { leCode?: string; tbPeriod?: string } = {}): Promise<TrialBalanceSummary[]> {
    return (await this.query(db, periodId, filter, false)).map(toSummary);
  }

  /** the same, with every trial balance's lines */
  async listWithLines(db: Queryable, periodId: string, filter: { leCode?: string; tbPeriod?: string } = {}): Promise<TrialBalance[]> {
    return (await this.query(db, periodId, filter, true)).map(toTrialBalance);
  }

  private async query(db: Queryable, periodId: string, filter: { leCode?: string; tbPeriod?: string }, withLines: boolean): Promise<Row[]> {
    const params: unknown[] = [periodId];
    const where = ['period_id = $1'];
    if (filter.leCode) { params.push(filter.leCode); where.push(`le_code = $${params.length}`); }
    if (filter.tbPeriod) { params.push(filter.tbPeriod); where.push(`tb_period = $${params.length}`); }
    const { rows } = await db.query<Row>(
      `SELECT ${SUMMARY_COLS}${withLines ? ', lines' : ''} FROM trial_balance_master WHERE ${where.join(' AND ')}
        ORDER BY tb_period DESC, le_code`,
      params,
    );
    return rows;
  }

  async get(db: Queryable, periodId: string, tbId: string): Promise<TrialBalance | null> {
    const { rows } = await db.query<Row>(
      `SELECT ${SUMMARY_COLS}, lines FROM trial_balance_master WHERE period_id = $1 AND tb_id = $2`,
      [periodId, tbId],
    );
    return rows[0] ? toTrialBalance(rows[0]) : null;
  }

  /**
   * insert, or replace the lines and totals of the entity's TB for that TB period (bumping `version`).
   * `tenant_id` is taken from the period's project_details row.
   */
  async upsert(db: Queryable, periodId: string, t: TrialBalanceWrite): Promise<TrialBalance> {
    const { rows } = await db.query<Row>(
      `INSERT INTO trial_balance_master
         (tenant_id, period_id, le_code, tb_period, lines, line_count, total_debit, total_credit, net_amount,
          is_balanced, source_file, uploaded_by)
       SELECT tenant_id, period_id, $2, $3, $4::jsonb, $5::integer, $6::numeric, $7::numeric, $8::numeric,
              $9::boolean, $10, $11
         FROM project_details WHERE period_id = $1
       ON CONFLICT ON CONSTRAINT trial_balance_master_entity_period_uq DO UPDATE SET
         lines = EXCLUDED.lines, line_count = EXCLUDED.line_count, total_debit = EXCLUDED.total_debit,
         total_credit = EXCLUDED.total_credit, net_amount = EXCLUDED.net_amount, is_balanced = EXCLUDED.is_balanced,
         source_file = EXCLUDED.source_file, uploaded_by = EXCLUDED.uploaded_by,
         version = trial_balance_master.version + 1, updated_at = now()
       RETURNING ${SUMMARY_COLS}, lines`,
      [periodId, t.leCode, t.tbPeriod, JSON.stringify(t.lines), t.lines.length, t.totalDebit, t.totalCredit,
        t.netAmount, t.isBalanced, t.sourceFile, t.uploadedBy],
    );
    return toTrialBalance(rows[0]);
  }

  /** Returns true when a row was deleted. */
  async delete(db: Queryable, periodId: string, tbId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      'DELETE FROM trial_balance_master WHERE period_id = $1 AND tb_id = $2',
      [periodId, tbId],
    );
    return (rowCount ?? 0) > 0;
  }

  /** every project period of the tenant that owns this period, newest first */
  async tenantPeriods(db: Queryable, periodId: string): Promise<TenantPeriod[]> {
    const { rows } = await db.query<{ period_id: string; duration: string; start_month: string; end_month: string }>(
      `SELECT period_id, duration, to_char(period_start, 'YYYY-MM') AS start_month,
              to_char(period_end, 'YYYY-MM') AS end_month
         FROM project_details
        WHERE tenant_id = (SELECT tenant_id FROM project_details WHERE period_id = $1)
        ORDER BY period_end DESC, period_start DESC`,
      [periodId],
    );
    return rows.map((r) => ({ periodId: r.period_id, duration: r.duration, startMonth: r.start_month, endMonth: r.end_month }));
  }

  /** the project period's status (OPEN / SOFT_CLOSED / LOCKED), or null when the period does not exist */
  async periodStatus(db: Queryable, periodId: string): Promise<string | null> {
    const { rows } = await db.query<{ period_status: string }>(
      'SELECT period_status FROM project_details WHERE period_id = $1',
      [periodId],
    );
    return rows[0]?.period_status ?? null;
  }
}
