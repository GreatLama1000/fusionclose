import type { SaveTrialBalanceInput } from '../../shared/trialBalance';

/**
 * Reads a trial balance file (.csv or .xlsx) into account lines grouped by legal entity, ready to be
 * saved through the trial balance API. Columns are found by their header, in any order:
 *   Legal Entity Code · LCOA · Description · Business Unit · Net Amount (or Debit + Credit)
 * A file may hold one entity or several; each becomes its own trial balance.
 */

export type ParsedTbFile = {
  /** one entry per legal entity, in the order they first appear */
  entities: { leCode: string; lines: SaveTrialBalanceInput['lines'] }[];
  /** account lines read (blank rows not counted) */
  rowCount: number;
};

type Cell = string | number | boolean | Date | null | undefined;

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** header names each column is recognised by (compared without case, spaces or punctuation) */
const ALIASES = {
  le: ['legalentitycode', 'lecode', 'entitycode', 'legalentity', 'entity', 'le'],
  lcoa: ['localchartofaccountslcoa', 'localchartofaccounts', 'lcoa', 'localaccount', 'accountcode', 'accountno', 'accountnumber', 'glaccount', 'account'],
  desc: ['localaccountdescription', 'accountdescription', 'description', 'accountname'],
  bu: ['businessunitbu', 'businessunit', 'bu'],
  amount: ['netamount', 'amount', 'balance', 'closingbalance', 'netbalance', 'net', 'value'],
  debit: ['debit', 'debitamount', 'dr'],
  credit: ['credit', 'creditamount', 'cr'],
} as const;
type ColKey = keyof typeof ALIASES;

/** RFC 4180-style CSV / TSV split: quoted fields, embedded commas and "" escapes */
function parseDelimited(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const first = text.split('\n')[0] ?? '';
  const delim = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === delim) { row.push(field.trim()); field = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') { row.push(field.trim()); rows.push(row); row = []; field = ''; continue; }
    field += c;
  }
  if (field.length || row.length) { row.push(field.trim()); rows.push(row); }
  return rows;
}

/** 1234.5, "1,234.50", "(1,234.50)", "-1 234", "€ 1.200" → number; blank → null; anything else → NaN */
export function parseAmount(v: Cell): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v !== 'string') return NaN;
  let s = v.trim();
  if (!s || s === '-' || s === '—') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  s = s.replace(/[\s$€£₹¥]/g, '').replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return neg ? -n : n;
}

const text = (v: Cell) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());

async function readGrid(file: File): Promise<Cell[][]> {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'xls') throw new Error('Old .xls workbooks cannot be read — save the sheet as .xlsx or .csv and upload that.');
  if (ext === 'xlsx') {
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    const sheets = await readXlsxFile(file);
    // the first sheet with an account-code header, else the first sheet
    const has = (r: unknown[]) => r.some((c) => (ALIASES.lcoa as readonly string[]).includes(norm(c)));
    const pick = sheets.find((s) => s.data.slice(0, 20).some((r) => has(r as unknown[]))) ?? sheets[0];
    return (pick?.data ?? []) as Cell[][];
  }
  return parseDelimited(await file.text());
}

export async function parseTbFile(file: File): Promise<ParsedTbFile> {
  let grid: Cell[][];
  try {
    grid = await readGrid(file);
  } catch (e) {
    throw new Error(e instanceof Error && e.message.startsWith('Old .xls') ? e.message : 'The file could not be read — is it a valid .xlsx or .csv?');
  }

  // header: the first row (of the first 20) that names an account-code column
  const hi = grid.slice(0, 20).findIndex((r) => r.some((c) => (ALIASES.lcoa as readonly string[]).includes(norm(c))));
  if (hi < 0) throw new Error('No header row found — the file needs an LCOA (account code) column. Start from the TB template.');
  const head = grid[hi].map(norm);
  const col = {} as Record<ColKey, number>;
  (Object.keys(ALIASES) as ColKey[]).forEach((k) => {
    // exact names in priority order, so "Net Amount" wins over a later "Amount"
    col[k] = -1;
    for (const a of ALIASES[k]) { const i = head.indexOf(a); if (i >= 0) { col[k] = i; break; } }
  });
  const missing: string[] = [];
  if (col.le < 0) missing.push('Legal Entity Code');
  if (col.amount < 0 && col.debit < 0 && col.credit < 0) missing.push('Net Amount (or Debit / Credit)');
  if (missing.length) throw new Error(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`);

  const at = (r: Cell[], k: ColKey) => (col[k] >= 0 ? r[col[k]] : undefined);
  const errors: string[] = [];
  const byEntity = new Map<string, SaveTrialBalanceInput['lines']>();
  let rowCount = 0;

  grid.slice(hi + 1).forEach((r, i) => {
    const line = hi + i + 2; // 1-based line in the file
    if (r.every((c) => text(c) === '')) return;
    const le = text(at(r, 'le'));
    const lcoa = text(at(r, 'lcoa'));
    // a total row at the foot ("Total", blank code) is not an account
    if (!lcoa && /total/i.test(r.map(text).join(' '))) return;
    rowCount += 1;
    const bad: string[] = [];
    if (!le) bad.push('no Legal Entity Code');
    if (!lcoa) bad.push('no LCOA');

    let amount: number | null = null;
    if (col.amount >= 0) {
      amount = parseAmount(at(r, 'amount'));
      if (Number.isNaN(amount)) bad.push(`amount “${text(at(r, 'amount'))}” is not a number`);
    } else {
      const d = parseAmount(at(r, 'debit'));
      const c = parseAmount(at(r, 'credit'));
      if (Number.isNaN(d)) bad.push(`debit “${text(at(r, 'debit'))}” is not a number`);
      if (Number.isNaN(c)) bad.push(`credit “${text(at(r, 'credit'))}” is not a number`);
      if (!Number.isNaN(d) && !Number.isNaN(c)) amount = d === null && c === null ? null : (d ?? 0) - (c ?? 0);
    }
    if (amount === null && !bad.length) bad.push('no amount');
    if (bad.length) { errors.push(`line ${line}: ${bad.join(', ')}`); return; }

    const list = byEntity.get(le) ?? [];
    list.push({ lcoa, description: text(at(r, 'desc')) || null, bu: text(at(r, 'bu')) || null, amount: amount! });
    byEntity.set(le, list);
  });

  if (errors.length) {
    const shown = errors.slice(0, 4).join('; ');
    throw new Error(`${errors.length} row${errors.length === 1 ? '' : 's'} could not be read — ${shown}${errors.length > 4 ? ` … and ${errors.length - 4} more` : ''}`);
  }
  if (!rowCount) throw new Error('No account lines found under the header.');
  return { entities: [...byEntity].map(([leCode, lines]) => ({ leCode, lines })), rowCount };
}

/** the TB template: header plus two example lines */
export const TB_TEMPLATE_CSV = [
  'Legal Entity Code,LCOA,Local Account Description,Business Unit,Net Amount',
  'DE01,1010,Cash at bank,Treasury,6204000',
  'DE01,4010,Revenue — goods,Sales,-6204000',
].join('\n');
