import type { CoaMapping, FsliFramework, FsliLine, FsliMappingDetails, SaveFsliMappingInput } from '../../shared/fsliMapping';
import { pool, Queryable, withTransaction } from '../db/pool';
import { badRequest, conflict, notFound, translateDbError } from '../errors';
import { FsliMappingRepository } from '../repositories/fsliMappingRepository';
import { LegalEntityRepository } from '../repositories/legalEntityRepository';
import { TrialBalanceRepository } from '../repositories/trialBalanceRepository';

/**
 * Business rules for the FSLI mapping screen. Loading returns the framework's headings, the period's mapped
 * accounts and confirmation, and the trial balance accounts. A save replaces the period's mapping, applies any
 * heading changes and records the confirmation, all in one transaction; locked periods are read-only.
 */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function framework(v: unknown): FsliFramework {
  if (v !== 'US_GAAP' && v !== 'IFRS') throw badRequest('framework must be US_GAAP or IFRS');
  return v;
}

function text(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string' || !v.trim()) throw badRequest(`${what} is required`);
  if (v.trim().length > max) throw badRequest(`${what} must be at most ${max} characters`);
  return v.trim();
}

const optText = (v: unknown, what: string, max: number) => (v === undefined || v === null || v === '' ? null : text(v, what, max));

function optBool(v: unknown, what: string): boolean | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'boolean') throw badRequest(`${what} must be true or false`);
  return v;
}

/** the mappings of the request, each under an existing line and each account listed once */
function parseMappings(raw: unknown, lines: Map<string, FsliLine>): CoaMapping[] {
  if (!Array.isArray(raw)) throw badRequest('mappings must be a list');
  const seen = new Set<string>();
  return raw.map((m, i) => {
    const where = `mapping ${i + 1}`;
    if (!isObj(m)) throw badRequest(`${where} must be an object`);
    const lcoa = text(m.lcoa, `${where}: lcoa`, 40);
    const leCode = optText(m.leCode, `${where}: leCode`, 40);
    const lineKey = text(m.lineKey, `${where}: lineKey`, 40);
    if (lines.get(lineKey)?.nodeType !== 'line') throw badRequest(`${where}: accounts cannot be mapped to “${lineKey}”`);
    const key = `${lcoa}|${leCode ?? ''}`;
    if (seen.has(key)) throw badRequest(`${where}: account ${lcoa}${leCode ? ` for ${leCode}` : ''} is mapped more than once`);
    seen.add(key);
    return { lcoa, leCode, lineKey, monetary: optBool(m.monetary, `${where}: monetary`) };
  });
}

function parseLineChanges(raw: unknown, lines: Map<string, FsliLine>): NonNullable<SaveFsliMappingInput['lines']> {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw badRequest('lines must be a list');
  return raw.map((l, i) => {
    const where = `heading ${i + 1}`;
    if (!isObj(l)) throw badRequest(`${where} must be an object`);
    const lineKey = text(l.lineKey, `${where}: lineKey`, 40);
    const line = lines.get(lineKey);
    if (!line) throw badRequest(`${where}: there is no heading “${lineKey}”`);
    if (l.sortOrder !== undefined && !Number.isInteger(l.sortOrder)) throw badRequest(`${where}: sortOrder must be a whole number`);
    const monetary = optBool(l.monetary, `${where}: monetary`);
    if (monetary !== null && line.nodeType !== 'line') throw badRequest(`${where}: only a line is monetary or non-monetary`);
    return {
      lineKey,
      label: optText(l.label, `${where}: label`, 200) ?? undefined,
      sortOrder: l.sortOrder as number | undefined,
      monetary: monetary ?? undefined,
    };
  });
}

export class FsliMappingService {
  constructor(
    private readonly repo = new FsliMappingRepository(),
    private readonly entities = new LegalEntityRepository(),
    private readonly periods = new TrialBalanceRepository(),
  ) {}

  async load(periodId: string, fw: string): Promise<FsliMappingDetails> {
    const wanted = framework(fw);
    try {
      if (!(await this.periods.periodStatus(pool, periodId))) throw notFound('Project period not found');
      return await this.read(pool, periodId, wanted);
    } catch (e) {
      throw translateDbError(e);
    }
  }

  async save(periodId: string, body: unknown): Promise<FsliMappingDetails> {
    if (!isObj(body)) throw badRequest('Body must be a JSON object');
    const fw = framework(body.framework);
    const confirmedBy = optText(body.confirmedBy, 'confirmedBy', 120);

    try {
      return await withTransaction(async (tx) => {
        const status = await this.periods.periodStatus(tx, periodId);
        if (!status) throw notFound('Project period not found');
        if (status === 'LOCKED') throw conflict('This period is locked — its FSLI mapping cannot be changed');

        const lines = new Map((await this.repo.lines(tx, fw)).map((l) => [l.lineKey, l]));
        const mappings = parseMappings(body.mappings, lines);
        const changes = parseLineChanges(body.lines, lines);
        for (const code of new Set(mappings.flatMap((m) => (m.leCode ? [m.leCode] : [])))) {
          if (!(await this.entities.findByCode(tx, periodId, code))) throw badRequest(`Entity not found: ${code}`);
        }

        for (const change of changes) await this.repo.updateLine(tx, fw, change);
        const setId = await this.repo.upsertSet(tx, periodId, fw, confirmedBy);
        await this.repo.replaceMappings(tx, setId, fw, mappings);
        return this.read(tx, periodId, fw);
      });
    } catch (e) {
      throw translateDbError(e);
    }
  }

  /** one query after another: inside a save they share the transaction's connection */
  private async read(db: Queryable, periodId: string, fw: FsliFramework): Promise<FsliMappingDetails> {
    const lines = await this.repo.lines(db, fw);
    const set = await this.repo.findSet(db, periodId, fw);
    return {
      framework: fw,
      lines,
      mappings: set ? await this.repo.mappings(db, set.setId) : [],
      accounts: await this.repo.tbAccounts(db, periodId),
      confirmedBy: set?.confirmedBy ?? null,
      confirmedAt: set?.confirmedAt ?? null,
    };
  }
}
