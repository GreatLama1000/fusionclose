/** What the Trial Balance page, its download template and the upload reader agree on. */

/** the template's text columns, all mandatory; the first four are the page's account columns */
export const TB_TEXT_COLUMNS = [
  'Legal Entity Code',
  'Local Chart of Accounts (LCOA)',
  'Local Account Description',
  'Business Unit (BU)',
  'Currency',
];

/** every ISO 4217 currency code the browser knows */
export const CURRENCIES: string[] = (Intl as unknown as { supportedValuesOf: (key: 'currency') => string[] })
  .supportedValuesOf('currency');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 2026-07 → Jul '26 */
export const monthLabel = (key: string) => `${MON[Number(key.slice(5, 7)) - 1]} '${key.slice(2, 4)}`;

/** a month column's header (Jul '26, Jul-26, July 2026, 2026-07, or an Excel date) → 2026-07; else null */
export function monthKey(header: unknown): string | null {
  if (header instanceof Date) return header.toISOString().slice(0, 7);
  const s = String(header ?? '').trim();
  if (/^20\d\d-(0[1-9]|1[0-2])$/.test(s)) return s;
  const m = /^([a-z]{3})[a-z]*[\s'’-]*((?:20)?\d\d)$/i.exec(s);
  const month = m ? MON.findIndex((x) => x.toLowerCase() === m[1].toLowerCase()) + 1 : 0;
  return m && month ? `${m[2].length === 2 ? '20' : ''}${m[2]}-${String(month).padStart(2, '0')}` : null;
}

/** every month from start to end, both yyyy-mm and inclusive */
export function monthsBetween(start: string, end: string): string[] {
  const out: string[] = [];
  let y = Number(start.slice(0, 4));
  let mo = Number(start.slice(5, 7));
  for (let k = start; k <= end; k = `${y}-${String(mo).padStart(2, '0')}`) {
    out.push(k);
    if (++mo > 12) { mo = 1; y++; }
  }
  return out;
}
