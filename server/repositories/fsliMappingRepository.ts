import type { CoaMapping, FsliFramework, FsliLine, SaveFsliMappingInput, TbAccount } from '../../shared/fsliMapping';
import type { Queryable } from '../db/pool';

/**
 * Data layer for the FSLI mapping screen: fsli_line_details, fsli_mapping_details and coa_mapping_details,
 * plus the accounts of the period's trial balances. SQL only — the rules live in the service.
 */

type LineRow = {
  line_key: string; parent_key: string | null; statement: FsliLine['statement']; node_type: FsliLine['nodeType'];
  label: string; sort_order: number; monetary: boolean | null;
};

export type MappingSet = { setId: string; confirmedBy: string | null; confirmedAt: string | null };

export class FsliMappingRepository {
  /** a framework's active headings, siblings in display order */
  async lines(db: Queryable, framework: FsliFramework): Promise<FsliLine[]> {
    const { rows } = await db.query<LineRow>(
      `SELECT l.line_key, p.line_key AS parent_key, l.statement, l.node_type, l.label, l.sort_order, l.monetary
         FROM fsli_line_details l
         LEFT JOIN fsli_line_details p ON p.line_id = l.parent_id
        WHERE l.framework = $1 AND l.active
        ORDER BY p.line_key NULLS FIRST, l.sort_order`,
      [framework],
    );
    return rows.map((r) => ({
      lineKey: r.line_key,
      parentKey: r.parent_key,
      statement: r.statement,
      nodeType: r.node_type,
      label: r.label,
      sortOrder: r.sort_order,
      monetary: r.monetary,
    }));
  }

  /** the period's mapping record for a framework, or null when nothing has been saved yet */
  async findSet(db: Queryable, periodId: string, framework: FsliFramework): Promise<MappingSet | null> {
    const { rows } = await db.query<{ set_id: string; confirmed_by: string | null; confirmed_at: Date | null }>(
      'SELECT set_id, confirmed_by, confirmed_at FROM fsli_mapping_details WHERE period_id = $1 AND framework = $2',
      [periodId, framework],
    );
    const r = rows[0];
    return r ? { setId: r.set_id, confirmedBy: r.confirmed_by, confirmedAt: r.confirmed_at?.toISOString() ?? null } : null;
  }

  /** create or re-stamp the period's mapping record; tenant_id comes from project_details. Returns its id. */
  async upsertSet(db: Queryable, periodId: string, framework: FsliFramework, confirmedBy: string | null): Promise<string> {
    const { rows } = await db.query<{ set_id: string }>(
      `INSERT INTO fsli_mapping_details (tenant_id, period_id, framework, confirmed_by, confirmed_at)
       SELECT tenant_id, period_id, $2, $3::text, CASE WHEN $3::text IS NULL THEN NULL ELSE now() END
         FROM project_details WHERE period_id = $1
       ON CONFLICT ON CONSTRAINT fsli_mapping_details_period_uq DO UPDATE SET
         confirmed_by = EXCLUDED.confirmed_by, confirmed_at = EXCLUDED.confirmed_at
       RETURNING set_id`,
      [periodId, framework, confirmedBy],
    );
    return rows[0].set_id;
  }

  async mappings(db: Queryable, setId: string): Promise<CoaMapping[]> {
    const { rows } = await db.query<{ lcoa: string; le_code: string | null; line_key: string; monetary: boolean | null }>(
      `SELECT m.lcoa, m.le_code, l.line_key, m.monetary
         FROM coa_mapping_details m
         JOIN fsli_line_details l ON l.line_id = m.line_id
        WHERE m.set_id = $1
        ORDER BY m.lcoa, m.le_code NULLS FIRST`,
      [setId],
    );
    return rows.map((r) => ({ lcoa: r.lcoa, leCode: r.le_code, lineKey: r.line_key, monetary: r.monetary }));
  }

  /** make the set hold exactly these mappings (line keys are looked up in the framework's headings) */
  async replaceMappings(db: Queryable, setId: string, framework: FsliFramework, mappings: CoaMapping[]): Promise<void> {
    await db.query('DELETE FROM coa_mapping_details WHERE set_id = $1', [setId]);
    if (!mappings.length) return;
    await db.query(
      `INSERT INTO coa_mapping_details (set_id, le_code, lcoa, line_id, monetary)
       SELECT $1, m."leCode", m.lcoa, l.line_id, m.monetary
         FROM jsonb_to_recordset($3::jsonb) AS m (lcoa text, "leCode" text, "lineKey" text, monetary boolean)
         JOIN fsli_line_details l ON l.framework = $2 AND l.line_key = m."lineKey"`,
      [setId, framework, JSON.stringify(mappings)],
    );
  }

  /** change a heading's wording, position or default; what is not given stays as it is */
  async updateLine(db: Queryable, framework: FsliFramework, line: NonNullable<SaveFsliMappingInput['lines']>[number]): Promise<void> {
    await db.query(
      `UPDATE fsli_line_details
          SET label = COALESCE($3, label), sort_order = COALESCE($4, sort_order), monetary = COALESCE($5, monetary)
        WHERE framework = $1 AND line_key = $2`,
      [framework, line.lineKey, line.label ?? null, line.sortOrder ?? null, line.monetary ?? null],
    );
  }

  /** the distinct accounts filed in the period's trial balances */
  async tbAccounts(db: Queryable, periodId: string): Promise<TbAccount[]> {
    const { rows } = await db.query<TbAccount>(
      `SELECT l.line ->> 'lcoa' AS lcoa, max(l.line ->> 'description') AS description,
              string_agg(DISTINCT l.line ->> 'bu', ', ') AS bu
         FROM trial_balance_master tb
         CROSS JOIN LATERAL jsonb_array_elements(tb.lines) AS l (line)
        WHERE tb.period_id = $1
        GROUP BY 1
        ORDER BY 1`,
      [periodId],
    );
    return rows;
  }
}
