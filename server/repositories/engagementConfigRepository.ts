import type { EngagementConfigRecord, EngagementConfigValues } from '../../shared/engagementSetup';
import type { Queryable } from '../db/pool';

/**
 * Data layer for `engagement_config`. One row per (period, legal entity name); the answers are jsonb.
 * SQL only — validation lives in the service.
 */

type Row = {
  config_id: string; period_id: string; le_name: string; config: EngagementConfigValues; version: number;
  created_at: Date; updated_at: Date;
};

const toRecord = (r: Row): EngagementConfigRecord => ({
  configId: r.config_id,
  periodId: r.period_id,
  entityName: r.le_name,
  values: r.config,
  version: r.version,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

export class EngagementConfigRepository {
  async list(db: Queryable, periodId: string): Promise<EngagementConfigRecord[]> {
    const { rows } = await db.query<Row>(
      'SELECT * FROM engagement_config WHERE period_id = $1 ORDER BY created_at, le_name',
      [periodId],
    );
    return rows.map(toRecord);
  }

  /** Returns true when a row was deleted. */
  async delete(db: Queryable, periodId: string, leName: string): Promise<boolean> {
    const { rowCount } = await db.query(
      'DELETE FROM engagement_config WHERE period_id = $1 AND le_name = $2',
      [periodId, leName],
    );
    return (rowCount ?? 0) > 0;
  }

  /**
   * Replace the answers of this entity's row (bumping `version`, keeping its config_id), or insert a new
   * row whose config_id is `<leCode>_config<next number>`. Update first, so editing never draws a number
   * from the sequence. Run inside a transaction.
   */
  async upsert(db: Queryable, periodId: string, leName: string, leCode: string, values: EngagementConfigValues): Promise<EngagementConfigRecord> {
    const json = JSON.stringify(values);
    const updated = await db.query<Row>(
      `UPDATE engagement_config
          SET config = $3, version = version + 1, updated_at = now()
        WHERE period_id = $1 AND le_name = $2
        RETURNING *`,
      [periodId, leName, json],
    );
    if (updated.rows[0]) return toRecord(updated.rows[0]);

    const { rows } = await db.query<Row>(
      `WITH n AS (SELECT nextval('engagement_config_seq') AS v)
       INSERT INTO engagement_config (period_id, le_name, config, config_id)
       SELECT $1, $2, $3, $4 || '_config' || lpad(n.v::text, greatest(4, length(n.v::text)), '0') FROM n
       RETURNING *`,
      [periodId, leName, json, leCode],
    );
    return toRecord(rows[0]);
  }
}
