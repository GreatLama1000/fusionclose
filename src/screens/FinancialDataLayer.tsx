import React, { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { useApp } from '../state/AppContext';
import type { TenantPeriod, TrialBalance } from '../../shared/trialBalance';
import type { CoaMapping, FsliLine } from '../../shared/fsliMapping';
import { FsliMappingState, useFsliMapping } from '../services/fsliMappingService';
import { trialBalanceApi } from '../api/trialBalanceClient';
import { tbPeriodLabel } from '../services/trialBalanceService';
import { monthLabel, monthsBetween } from '../services/tbColumns';
import { useTbUploads, TbUploads, TbUploadModal, TbStatusButton, TbSettingsPanel } from '../components/TbUpload';
import { TbReview } from '../components/TbReview';
import { JournalEntriesTab, useJournal } from './journal/JournalEntries';
import { Clip, GridCol, GridHead, useGrid } from '../components/grid/Grid';
import { useDismissOnClick } from '../hooks/useDismissOnClick';

/**
 * Financial Data Layer — ported from docs/design/Fusion Close.dc.html,
 * block `<sc-if value="{{ is.upload }}">` lines 1183–1552.
 *
 * One screen, two visible tabs (Trial Balance / Journal Entries) plus the FSLI
 * mapping sub-view, which is reached from the TB tab's mapping button and hides
 * the header while open (`fdlHeaderOn`, line 10583).
 *
 * The FSLI hierarchy and mapping are loaded from and saved to the database (services/fsliMappingService.ts).
 *
 * Design data: tbAccounts 10191, tbMonthDefs 10204, tsSeed 6000,
 * fsliTree 5927, fsliCatalog 5893, fsliDefaultMap 5916, fsliMonDefault 5922.
 */

/* ============================== shared ============================== */

const SECTION: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  background: '#ECEFF6',
  border: '1px solid rgba(255,255,255,.75)',
  boxShadow: '9px 9px 22px rgba(166,175,195,.5),-9px -9px 22px rgba(255,255,255,.95)',
};

const INSET: React.CSSProperties = {
  background: '#E4E8F0',
  border: '1px solid #CBD2E0',
  boxShadow: 'inset 2px 2px 5px rgba(166,175,195,.4),inset -2px -2px 5px rgba(255,255,255,.9)',
  borderRadius: '9px',
  color: '#333D55',
  font: 'inherit',
  outline: 'none',
};

const SOFT_BTN: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '32px',
  padding: '0 12px',
  borderRadius: '9px',
  background: '#E4E8F0',
  boxShadow: '1px 1px 3px rgba(166,175,195,.5),-1px -1px 3px rgba(255,255,255,.9)',
  fontSize: '11.5px',
  fontWeight: 700,
  color: '#65708C',
};

const PRIMARY_BTN: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '7px',
  height: '32px',
  padding: '0 15px',
  borderRadius: '9px',
  background: 'linear-gradient(145deg,#3B82F6,#2563EB)',
  fontSize: '12px',
  fontWeight: 700,
  color: '#fff',
};


/* =========================== trial balance =========================== */

/* The grid is built from the trial balances in trial_balance_master of the selected project period, plus
   any other periods of the client ticked in the Periods drop-down
   (GET /api/v1/periods/:periodId/trial-balances?include=lines). */

/** one month as a column: its label and the quarter and year it rolls up into */
type MonthCol = { key: string; label: string; q: string; fy: string };

/** 2026-07 → Jul '26 (Q3 2026, FY 2026) */
function monthMeta(key: string): MonthCol {
  const y = key.slice(0, 4);
  return { key, label: monthLabel(key), q: `Q${Math.ceil(Number(key.slice(5, 7)) / 3)} ${y}`, fy: `FY ${y}` };
}

/**
 * The month a trial balance is stated at — the last month of its TB period: 2026-07 → 2026-07,
 * 2026-Q2 → 2026-06, 2026-H1 → 2026-06. A fiscal year ends where its project period does
 * (December when that period is not known).
 */
function closingMonth(tbPeriod: string, filedIn?: TenantPeriod): string {
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-Q([1-4])$/.exec(tbPeriod))) return `${m[1]}-${String(Number(m[2]) * 3).padStart(2, '0')}`;
  if ((m = /^(\d{4})-H([12])$/.exec(tbPeriod))) return `${m[1]}-${m[2] === '1' ? '06' : '12'}`;
  if ((m = /^FY(\d{4})$/.exec(tbPeriod))) return filedIn?.duration === tbPeriod ? filedIn.endMonth : `${m[1]}-12`;
  return tbPeriod;
}

/** which TB is kept when two close in the same month: the finest one (month, quarter, half, year) */
const tbFineness = (tbPeriod: string) => (tbPeriod.startsWith('FY') ? 3 : tbPeriod.includes('H') ? 2 : tbPeriod.includes('Q') ? 1 : 0);

/** "6 entities · 60 account lines · Jul '26–Sep '26" — what the grid holds and the months it spans */
function tbCounter(entities: number, lines: number, cols: MonthCol[]): string {
  if (!entities) return 'No trial balances';
  const span = cols.length === 1 ? cols[0].label : `${cols[0].label}–${cols[cols.length - 1].label}`;
  return `${entities} entit${entities === 1 ? 'y' : 'ies'} · ${lines} account line${lines === 1 ? '' : 's'} · ${span}`;
}

const formats = new Map<string, Intl.NumberFormat>();
/** the currency pipe: 1234.5 in EUR → € 1,234.5; with no (or no single) currency, the plain number */
function money(n: number, currency: string): string {
  let f = formats.get(currency);
  if (!f) {
    f = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 0, maximumFractionDigits: 2, ...(currency ? { style: 'currency', currency } : null),
    });
    formats.set(currency, f);
  }
  // one non-breaking space after the symbol (Intl adds its own only for codes such as CHF)
  return f.formatToParts(n).map((p) => (p.type === 'currency' ? `${p.value} ` : p.type === 'literal' ? '' : p.value)).join('');
}
/** accounting style: credits in brackets, a dash for nil */
const fmtNet = (n: number, currency: string) => (n === 0 ? '—' : n < 0 ? `(${money(-n, currency)})` : money(n, currency));
/** sums of cent amounts, kept to the cent */
const cents = (n: number) => Math.round(n * 100) / 100;

/** applies a screen update as a cross-fade, where the browser can and the user has not asked for less motion */
function crossFade(update: () => void) {
  const doc = document as unknown as { startViewTransition?: (cb: () => void) => unknown };
  if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) update();
  else doc.startViewTransition(() => flushSync(update));
}

type Gran = 'monthly' | 'quarterly' | 'annually' | 'custom';

/** one trial-balance account and its closing balance per period bucket */
type TbRow = { key: string; head: [string, string, string, string, string]; vals: number[] };

/** period columns are always shown newest first, whatever column order the table has remembered */
const isPeriodCol = (key: string) => key.startsWith('b:');

function TrialBalanceTab({
  onOpenFsli,
  unmapped,
  mapping,
  up,
}: {
  onOpenFsli: () => void;
  /** trial balance accounts without a line item; null until loaded */
  unmapped: number | null;
  /** how many accounts there are to map, and under which framework */
  mapping: { accounts: number | null; framework: string; error: string | null };
  /** the TB upload queue — held by the screen so uploads outlive this tab */
  up: TbUploads;
}) {
  const [upOpen, setUpOpen] = useState(false);
  const [setOpen, setSetOpen] = useState(false);
  const [gran, setGran] = useState<Gran>('monthly');
  const [custOpen, setCustOpen] = useState(false);
  /* the custom range is held as months, so it stays put when periods are added to the grid */
  const [custFromKey, setCustFromKey] = useState<string | null>(null);
  const [custToKey, setCustToKey] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [valOpen, setValOpen] = useState(false);

  const { periodId } = useApp();

  /* ---- the client's other periods, and which of them are ticked to show beside the current one ---- */
  const [perOpen, setPerOpen] = useState(false);
  const [periods, setPeriods] = useState<{ list: TenantPeriod[]; error: string | null }>({ list: [], error: null });
  const [picked, setPicked] = useState<{ forPeriod: string; ids: string[] }>({ forPeriod: periodId, ids: [] });
  useEffect(() => {
    const ctrl = new AbortController();
    setPeriods({ list: [], error: null });
    trialBalanceApi
      .tenantPeriods(periodId, ctrl.signal)
      .then((list) => setPeriods({ list, error: null }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setPeriods({ list: [], error: e instanceof Error ? e.message : 'Could not load periods' });
      });
    return () => ctrl.abort();
  }, [periodId]);
  // ticks belong to the period they were made on; in the list's order (newest first)
  const extraIds = picked.forPeriod === periodId
    ? periods.list.filter((p) => p.periodId !== periodId && picked.ids.includes(p.periodId)).map((p) => p.periodId)
    : [];
  const extraKey = extraIds.join(',');
  const togglePeriod = (id: string) => setPicked({
    forPeriod: periodId,
    ids: extraIds.includes(id) ? extraIds.filter((x) => x !== id) : [...extraIds, id],
  });

  /* ---- the shown periods' trial balances, reloaded after every upload ---- */
  /* forPeriod and shown say what the balances held are of: they stay on screen while the next ones load */
  const [tbState, setTbState] = useState<{ tbs: TrialBalance[]; forPeriod: string; shown: string[]; loading: boolean; error: string | null }>(
    { tbs: [], forPeriod: '', shown: [], loading: true, error: null },
  );
  useEffect(() => {
    const ctrl = new AbortController();
    setTbState((s) => ({ ...s, loading: true, error: null }));
    const ids = [periodId, ...(extraKey ? extraKey.split(',') : [])];
    Promise.all(ids.map((id) => trialBalanceApi.listWithLines(id, ctrl.signal)))
      // current period first, and within a period the finest TBs first — the order duplicates are settled in
      .then((lists) => crossFade(() => {
        if (ctrl.signal.aborted) return;
        setTbState({
          tbs: lists.flatMap((l) => [...l].sort((a, b) => tbFineness(a.tbPeriod) - tbFineness(b.tbPeriod))),
          forPeriod: periodId,
          shown: ids,
          loading: false,
          error: null,
        });
      }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setTbState({ tbs: [], forPeriod: periodId, shown: [], loading: false, error: e instanceof Error ? e.message : 'Could not load trial balances' });
      });
    return () => ctrl.abort();
  }, [periodId, extraKey, up.savedTick]);
  /** nothing of this period to show yet — as opposed to refreshing what is already on screen */
  const waiting = tbState.forPeriod !== periodId || (tbState.loading && !tbState.tbs.length);
  /**
   * one TB per entity per closing month, so a balance is never counted twice. Only the entities with a TB in
   * the current period are shown; the other periods add history for them.
   */
  const filed = useMemo(() => {
    const current = new Set(tbState.tbs.filter((t) => t.periodId === periodId).map((t) => t.leCode));
    const byKey = new Map<string, { tb: TrialBalance; month: string }>();
    tbState.tbs.filter((t) => current.has(t.leCode)).forEach((tb) => {
      const month = closingMonth(tb.tbPeriod, periods.list.find((p) => p.periodId === tb.periodId));
      const key = `${tb.leCode}|${month}`;
      if (!byKey.has(key)) byKey.set(key, { tb, month });
    });
    return [...byKey.values()];
  }, [tbState.tbs, periods.list, periodId]);
  const tbs = useMemo(() => filed.map((f) => f.tb), [filed]);

  /**
   * every month of the shown periods, with or without a balance, oldest first (the custom-range picker and
   * counter); the grid shows them newest first
   */
  const months = useMemo(() => {
    const shown = [periodId, ...tbState.shown];
    const keys = new Set(filed.map((f) => f.month));
    periods.list
      .filter((p) => shown.includes(p.periodId))
      .forEach((p) => monthsBetween(p.startMonth, p.endMonth).forEach((k) => keys.add(k)));
    return [...keys].sort().map(monthMeta);
  }, [filed, periods.list, periodId, tbState.shown]);
  /** account rows: entity + LCOA + business unit, with the amount at each closing month */
  const accounts = useMemo(() => {
    const byKey = new Map<string, { key: string; head: [string, string, string, string, string]; at: Record<string, number> }>();
    filed.forEach(({ tb: t, month }) => t.lines.forEach((l) => {
      // balances in different currencies are never put on one row
      const key = `${t.leCode}|${l.lcoa}|${l.bu ?? ''}|${l.currency ?? ''}`;
      const row = byKey.get(key) ?? { key, head: [t.leCode, l.lcoa, l.description ?? '', l.bu ?? '', l.currency ?? ''], at: {} };
      if (!row.head[2] && l.description) row.head[2] = l.description;
      row.at[month] = cents((row.at[month] ?? 0) + l.amount);
      byKey.set(key, row);
    }));
    return [...byKey.values()].sort((a, b) => a.head[0].localeCompare(b.head[0]) || a.head[1].localeCompare(b.head[1], undefined, { numeric: true }));
  }, [filed]);

  const last = Math.max(0, months.length - 1);
  /** the custom range's ends as column indexes; unset (or no longer shown) falls back to the first three */
  const indexOfPeriod = (key: string | null, fallback: number) => {
    const i = months.findIndex((m) => m.key === key);
    return i < 0 ? fallback : i;
  };
  const custFrom = indexOfPeriod(custFromKey, 0);
  const custTo = indexOfPeriod(custToKey, Math.min(2, last));
  const buckets = useMemo(() => {
    if (gran === 'quarterly' || gran === 'annually') {
      const field = gran === 'quarterly' ? 'q' : 'fy';
      const map: Record<string, { label: string; months: number[] }> = {};
      months.forEach((m, mi) => {
        const k = m[field];
        (map[k] = map[k] ?? { label: k, months: [] }).months.push(mi);
      });
      return Object.values(map).reverse(); // newest first
    }
    if (gran === 'custom' && months.length) {
      const fi = Math.min(custFrom, custTo, last);
      const ti = Math.min(Math.max(custFrom, custTo), last);
      const sel: number[] = [];
      for (let i = fi; i <= ti; i++) sel.push(i);
      return [{ label: `Custom · ${months[fi].label}–${months[ti].label}`, months: sel }];
    }
    return months.map((m, mi) => ({ label: m.label, months: [mi] })).reverse(); // newest first
  }, [gran, custFrom, custTo, months, last]);

  /* balances are as at a date, so a quarter, year or custom range is never a sum: it shows its closing
     balance — each entity's latest filed month inside it (an account missing from that TB is nil) */
  const entityMonths = new Set(filed.map((f) => `${f.tb.leCode}|${f.month}`));
  const rows: TbRow[] = accounts.map((a) => {
    const vals = buckets.map((b) => {
      const closing = [...b.months].reverse().find((mi) => entityMonths.has(`${a.head[0]}|${months[mi].key}`));
      return closing === undefined ? 0 : a.at[months[closing].key] ?? 0;
    });
    return { key: a.key, head: a.head, vals };
  });
  const entityCount = new Set(tbs.map((t) => t.leCode)).size;

  /* stable keys — the period buckets change with the granularity */
  const gridCols = useMemo<GridCol[]>(() => [
    { key: 'le', label: 'Legal Entity Code', w: 130 },
    { key: 'lcoa', label: 'Local Chart of Accounts (LCOA)', w: 150 },
    { key: 'desc', label: 'Local Account Description', w: 240 },
    { key: 'bu', label: 'Business Unit (BU)', w: 150 },
    ...buckets.map((b) => ({ key: `b:${b.label}`, label: b.label, w: 130, align: 'right' as const, num: true })),
  ], [buckets]);
  const bIdx: Record<string, number> = Object.fromEntries(buckets.map((b, i) => [`b:${b.label}`, i]));
  const g = useGrid<TbRow>('fdl-tb2', gridCols, rows, (r, k) => {
    if (k === 'le') return r.head[0];
    if (k === 'lcoa') return r.head[1];
    if (k === 'desc') return r.head[2];
    if (k === 'bu') return r.head[3];
    return bIdx[k] !== undefined ? r.vals[bIdx[k]] : '';
  }, {
    defFreeze: 'le', rowKey: (r) => r.key,
    // each legal entity's accounts stay together (and sort among themselves) so each can carry a subtotal
    groupOf: (r) => r.head[0], sortWithinGroups: true,
    screenOrdered: isPeriodCol,
  });
  /**
   * Debit and credit totals of a set of account rows for one column — a month / quarter / fiscal-year bucket
   * (whatever the granularity filter shows); null for the text columns. The totals carry a currency only when
   * every row is in the same one.
   */
  const drCrOf = (list: TbRow[], k: string): { dr: number; cr: number; net: number; currency: string } | null => {
    if (bIdx[k] === undefined) return null;
    let dr = 0;
    let cr = 0;
    list.forEach((x) => {
      const v = x.vals[bIdx[k]];
      if (v > 0) dr += v; else cr -= v;
    });
    const currency = list.every((x) => x.head[4] === list[0].head[4]) ? list[0]?.head[4] ?? '' : '';
    return { dr: cents(dr), cr: cents(cr), net: cents(dr - cr), currency };
  };
  /**
   * a subtotal / total cell: a dash when debits equal credits (the column ties); otherwise Dr and Cr plus
   * the difference, so an out-of-balance column shows what is off
   */
  const drCrCell = (t: { dr: number; cr: number; net: number; currency: string }) => (t.net === 0 ? (
    <span title={`Dr ${money(t.dr, t.currency)} = Cr ${money(t.cr, t.currency)}`}>—</span>
  ) : (
    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '1px', lineHeight: 1.3, padding: '5px 0' }}>
      <span>Dr {money(t.dr, t.currency)}</span>
      <span>Cr ({money(t.cr, t.currency)})</span>
      <span>Net {fmtNet(t.net, t.currency)}</span>
    </span>
  ));

  /* ---- validations: every figure comes from the balances shown and the saved FSLI mapping ---- */
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const firstFew = (list: string[]) => `${list.slice(0, 5).join('; ')}${list.length > 5 ? `; and ${list.length - 5} more` : ''}`;
  /** ok null = nothing to check yet */
  const checks: { ok: boolean | null; text: string }[] = [];
  if (waiting) checks.push({ ok: null, text: 'Loading trial balances…' });
  else if (tbState.error) checks.push({ ok: false, text: `Could not load trial balances — ${tbState.error}` });
  else if (!tbs.length) checks.push({ ok: false, text: 'No trial balances uploaded for this period yet.' });
  else {
    checks.push({ ok: true, text: `${count(tbs.length, 'trial balance')} loaded for ${count(entityCount, 'entity', 'entities')}.` });

    const off = tbs.filter((t) => !t.isBalanced).map((t) => {
      const currency = t.lines.every((l) => l.currency === t.lines[0].currency) ? t.lines[0]?.currency ?? '' : '';
      return `${t.leCode} ${tbPeriodLabel(t.tbPeriod)} by ${money(Math.abs(t.netAmount), currency)}`;
    });
    checks.push(off.length
      ? { ok: false, text: `Debits and credits differ in ${off.length} of ${count(tbs.length, 'trial balance')}: ${firstFew(off)}.` }
      : { ok: true, text: `Debits equal credits in ${tbs.length === 1 ? 'the trial balance' : `all ${tbs.length} trial balances`}.` });

    // each column of the grid, one currency at a time
    const untied = buckets.flatMap((b, bi) => {
      const net: Record<string, number> = {};
      rows.forEach((r) => { net[r.head[4]] = cents((net[r.head[4]] ?? 0) + r.vals[bi]); });
      return Object.entries(net).filter(([, v]) => v !== 0).map(([currency, v]) => `${b.label} ${fmtNet(v, currency)}`);
    });
    checks.push(untied.length
      ? { ok: false, text: `Net Amount does not sum to nil: ${firstFew(untied)}.` }
      : { ok: true, text: `Net Amount sums to nil in ${buckets.length === 1 ? buckets[0].label : `all ${buckets.length} period columns`}.` });
  }
  const total = mapping.accounts;
  if (unmapped === null || total === null) {
    checks.push(mapping.error ? { ok: false, text: `Could not load the FSLI mapping — ${mapping.error}` } : { ok: null, text: 'Loading the FSLI mapping…' });
  } else if (total) {
    checks.push(unmapped
      ? { ok: false, text: `${unmapped} of ${count(total, 'account')} ${unmapped === 1 ? 'awaits' : 'await'} FSLI mapping (${mapping.framework}).` }
      : { ok: true, text: `${total === 1 ? 'The only account is' : `All ${total} accounts are`} mapped to a Financial Statement Line Item (${mapping.framework}).` });
  }
  const issues = checks.filter((c) => c.ok === false).length;
  const passed = checks.every((c) => c.ok === true);

  return (
    <section
      style={{
        ...SECTION,
        padding: '22px',
        ...(full
          ? { position: 'fixed', top: 0, right: 0, bottom: 0, left: '68px', zIndex: 400, borderRadius: 0 }
          : { flex: 1, minHeight: 0, borderRadius: '18px' }),
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', flexWrap: 'wrap', marginBottom: '12px' }}>
        {/* FSLI mapping status */}
        <button
          type="button"
          className="fc-h fc-btn"
          onClick={onOpenFsli}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '8px', height: '32px', padding: '0 13px',
            borderRadius: '9px', fontSize: '11.5px', fontWeight: 700,
            ...(unmapped !== 0
              ? { background: 'rgba(245,158,11,.12)', border: '1px solid rgba(245,158,11,.5)', color: '#B45309' }
              : { background: 'rgba(34,197,94,.12)', border: '1px solid rgba(34,197,94,.45)', color: '#15803D' }),
          }}
        >
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: unmapped !== 0 ? '#F59E0B' : '#16A34A' }} />
          {unmapped === null ? 'FSLI mapping' : unmapped > 0 ? `FSLI mapping · ${unmapped} pending` : 'FSLI mapping · all mapped'}
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>

        {/* validations */}
        <div style={{ position: 'relative' }}>
          <button
            type="button" className="fc-h fc-btn" onClick={() => setValOpen((v) => !v)}
            title="View trial-balance validations"
            style={{
              ...SOFT_BTN,
              color: issues ? '#B45309' : passed ? '#15803D' : '#65708C',
              border: `1px solid ${issues ? 'rgba(245,158,11,.45)' : passed ? 'rgba(34,197,94,.4)' : '#D3D9E6'}`,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 12l2 2 4-4M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" />
            </svg>
            Validations
            {issues > 0 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '15px', height: '15px', padding: '0 3px', borderRadius: '999px', background: '#F59E0B', color: '#fff', fontSize: '9px', fontWeight: 700 }}>
                {issues}
              </span>
            )}
          </button>
          {valOpen && (
            <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 119 }} onClick={() => setValOpen(false)} />
              <div
                style={{
                  position: 'absolute', top: '38px', left: 0, zIndex: 120, width: '330px',
                  background: '#F1F3F9', border: '1px solid #D3D9E6', borderRadius: '12px',
                  boxShadow: '0 16px 36px rgba(45,54,80,.26)', padding: '12px',
                }}
              >
                <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase', color: '#9AA3BA', marginBottom: '8px' }}>
                  Trial balance validations
                </div>
                {checks.map((c) => (
                  <div key={c.text} style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', padding: '5px 0' }}>
                    <span style={{ flex: 'none', marginTop: '5px', width: '8px', height: '8px', borderRadius: '50%', background: c.ok === null ? '#A6AEC2' : c.ok ? '#16A34A' : '#F59E0B' }} />
                    <span style={{ flex: 1, fontSize: '11.5px', color: '#333D55', lineHeight: 1.4 }}>{c.text}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* granularity */}
        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
          <select
            value={gran}
            onChange={(e) => setGran(e.target.value as Gran)}
            style={{ ...INSET, height: '32px', fontSize: '12px', fontWeight: 700, padding: '0 10px' }}
          >
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="annually">Annually</option>
            <option value="custom">Custom</option>
          </select>
          {gran === 'custom' && (
            <>
              <button
                type="button" className="fc-h fc-btn" onClick={() => setCustOpen((v) => !v)}
                title="Set custom period range"
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: '32px', width: '34px', borderRadius: '9px', background: '#E4E8F0', border: '1px solid #3B5BDB', color: '#3B5BDB' }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M3 10h18M8 3v4M16 3v4" />
                </svg>
              </button>
              {custOpen && (
                <div
                  style={{
                    position: 'absolute', top: '38px', left: 0, zIndex: 120, background: '#F1F3F9',
                    border: '1px solid #D3D9E6', borderRadius: '12px', boxShadow: '0 16px 36px rgba(45,54,80,.26)',
                    padding: '12px', width: '232px', display: 'flex', flexDirection: 'column', gap: '9px',
                  }}
                >
                  <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase', color: '#9AA3BA' }}>
                    Custom period
                  </div>
                  {([['From period', custFrom, setCustFromKey], ['To period', custTo, setCustToKey]] as const).map(([label, val, setter]) => (
                    <label key={label} style={{ fontSize: '11px', fontWeight: 700, color: '#65708C', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {label}
                      <select
                        value={val}
                        onChange={(e) => setter(months[Number(e.target.value)].key)}
                        style={{ ...INSET, height: '32px', borderRadius: '8px', fontSize: '12px', padding: '0 9px', boxShadow: 'none' }}
                      >
                        {months.map((m, i) => <option key={m.key} value={i}>{m.label}</option>)}
                      </select>
                    </label>
                  ))}
                  <button
                    type="button" className="fc-h fc-btn" onClick={() => setCustOpen(false)}
                    style={{ textAlign: 'center', height: '32px', lineHeight: '32px', borderRadius: '8px', background: 'linear-gradient(145deg,#3B82F6,#2563EB)', color: '#fff', fontSize: '12px', fontWeight: 700 }}
                  >
                    Apply range
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* periods to show — the current one always, others on request */}
        <div style={{ position: 'relative' }}>
          <button
            type="button" className="fc-h fc-btn" onClick={() => setPerOpen((v) => !v)}
            title="Show other periods beside the current one" aria-expanded={perOpen}
            style={{ ...SOFT_BTN, ...(extraIds.length ? { color: '#2563EB', border: '1px solid rgba(59,130,246,.45)' } : null) }}
          >
            Periods
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {perOpen && (
            <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 119 }} onClick={() => setPerOpen(false)} />
              <div
                role="group" aria-label="Periods shown"
                style={{
                  position: 'absolute', top: '38px', left: 0, zIndex: 120, width: '220px', maxHeight: '300px', overflowY: 'auto',
                  background: '#F1F3F9', border: '1px solid #D3D9E6', borderRadius: '12px',
                  boxShadow: '0 16px 36px rgba(45,54,80,.26)', padding: '12px',
                }}
              >
                <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase', color: '#9AA3BA', marginBottom: '8px' }}>
                  Periods
                </div>
                {periods.list.map((p) => {
                  const current = p.periodId === periodId;
                  return (
                    <label
                      key={p.periodId}
                      style={{ display: 'flex', alignItems: 'center', gap: '9px', padding: '5px 0', fontSize: '12px', fontWeight: 600, color: current ? '#7A84A0' : '#333D55', cursor: current ? 'default' : 'pointer' }}
                    >
                      <input
                        type="checkbox" disabled={current}
                        checked={current || extraIds.includes(p.periodId)}
                        onChange={() => togglePeriod(p.periodId)}
                      />
                      <span style={{ flex: 1 }}>{tbPeriodLabel(p.duration)}</span>
                      {current && <span style={{ fontSize: '10px', color: '#9AA3BA' }}>Current</span>}
                    </label>
                  );
                })}
                {!periods.list.length && (
                  <div style={{ fontSize: '11.5px', color: periods.error ? '#B42318' : '#7A84A0' }}>
                    {periods.error ? `Could not load periods — ${periods.error}` : 'Loading…'}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* what is ticked — the cross unticks it; the current period always stays */}
        {periods.list
          .filter((p) => p.periodId === periodId || extraIds.includes(p.periodId))
          .map((p) => {
            const current = p.periodId === periodId;
            const name = tbPeriodLabel(p.duration);
            return (
              <span
                key={p.periodId}
                title={current ? `${name} is the current period` : undefined}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px', height: '28px', padding: current ? '0 11px' : '0 6px 0 11px',
                  borderRadius: '9px', fontSize: '11.5px', fontWeight: 700, whiteSpace: 'nowrap',
                  ...(current
                    ? { color: '#65708C', background: '#E4E8F0', border: '1px solid #D3D9E6' }
                    : { color: '#2563EB', background: 'rgba(59,130,246,.1)', border: '1px solid rgba(59,130,246,.45)' }),
                }}
              >
                {name}
                {!current && (
                  <button
                    type="button" className="fc-btn" onClick={() => togglePeriod(p.periodId)}
                    title={`Remove ${name}`} aria-label={`Remove ${name}`}
                    style={{ width: '16px', height: '16px', borderRadius: '5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', lineHeight: 1, color: '#2563EB' }}
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })}

        <div style={{ flex: 1 }} />
        <span
          style={{ fontSize: '11px', color: '#9AA3BA' }}
          title="Account lines across the period's trial balances; TBs are filed per entity for each month (or quarter / year) inside the project period"
        >
          {waiting ? 'Loading…' : tbCounter(entityCount, accounts.length, months)}
        </span>
        <button
          type="button" className="fc-h fc-btn" onClick={() => setFull((v) => !v)}
          title={full ? 'Exit full screen' : 'View table full screen'}
          style={{ ...SOFT_BTN, width: '34px', padding: 0, justifyContent: 'center' }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={full ? 'M4 9h5V4M20 9h-5V4M20 15h-5v5M4 15h5v5' : 'M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5'} />
          </svg>
        </button>
        {/* ingestion cadence */}
        <div style={{ position: 'relative' }}>
          <button
            type="button" className="fc-h fc-btn" onClick={() => setSetOpen((v) => !v)}
            title={`TB upload settings — ${up.settings.freq.toLowerCase()} ingestion`} aria-label="TB upload settings" aria-expanded={setOpen}
            style={{ ...SOFT_BTN, width: '34px', padding: 0, justifyContent: 'center', ...(setOpen ? { color: '#2563EB', border: '1px solid rgba(59,130,246,.45)' } : null) }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
          {setOpen && <TbSettingsPanel up={up} onClose={() => setSetOpen(false)} />}
        </div>
        {/* upload status — progress ring and activity list */}
        <TbStatusButton up={up} onOpen={() => setUpOpen(true)} />
        <button type="button" className="fc-h fc-btn" onClick={() => setUpOpen(true)} style={PRIMARY_BTN}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
          </svg>
          Upload TB
        </button>
      </div>

      {/* the rows of a file that has been read, awaiting Save */}
      <TbReview up={up} onSaved={() => setUpOpen(false)} />

      {upOpen && (
        <TbUploadModal up={up} period={periods.list.find((p) => p.periodId === periodId)} onClose={() => setUpOpen(false)} onSettings={() => { setUpOpen(false); setSetOpen(true); }} />
      )}

      {/* a slow refresh dims the table after a moment; a quick one is never seen */}
      <div
        aria-busy={tbState.loading}
        style={{
          overflow: 'auto', border: '1px solid #DCE0EB', borderRadius: '12px', flex: 1, minHeight: 0,
          opacity: tbState.loading && !waiting ? 0.65 : 1, transition: `opacity .2s ease ${tbState.loading ? '.25s' : '0s'}`,
        }}
      >
        {(waiting || tbState.error || !tbs.length) ? (
          <div
            role={tbState.error ? 'alert' : 'status'}
            style={{ padding: '40px 20px', textAlign: 'center', fontSize: '12.5px', color: tbState.error ? '#B42318' : '#7A84A0', fontWeight: tbState.error ? 700 : 400 }}
          >
            {waiting
              ? 'Loading trial balances…'
              : tbState.error
                ? `Could not load trial balances — ${tbState.error}`
                : (
                  <>
                    <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#232C42', marginBottom: '4px' }}>No trial balances for this period yet</div>
                    Use <b>Upload TB</b> to add one file per TB period — each entity in the file is saved as its own trial balance.
                  </>
                )}
          </div>
        ) : (
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: 'max-content', minWidth: '100%', font: 'inherit', tableLayout: 'fixed' }}>
          <thead>
            <GridHead g={g} />
          </thead>
          <tbody>
            {g.rows.flatMap((r, ri) => {
              const line = (
                <tr key={r.key}>
                  {g.cols.map((c) => {
                    const bg = '#ECEFF6';
                    if (c.key === 'le') return <td key={c.key} style={g.td(c, bg, { fontWeight: 700, color: '#232C42', fontSize: '10.5px' })}><Clip g={g} rk={r.key} ck={c.key}>{r.head[0]}</Clip></td>;
                    if (c.key === 'lcoa') return <td key={c.key} style={g.td(c, bg, { color: '#333D55', fontWeight: 600, fontSize: '10.5px' })}><Clip g={g} rk={r.key} ck={c.key}>{r.head[1]}</Clip></td>;
                    if (c.key === 'desc' || c.key === 'bu') {
                      return <td key={c.key} style={g.td(c, bg, { color: '#65708C', fontSize: '10.5px' })}><Clip g={g} rk={r.key} ck={c.key}>{r.head[c.key === 'desc' ? 2 : 3]}</Clip></td>;
                    }
                    const v = r.vals[bIdx[c.key]];
                    return (
                      <td key={c.key} style={g.td(c, bg, { fontSize: '10.5px', fontVariantNumeric: 'tabular-nums', color: v < 0 ? '#B42318' : '#333D55' })}>
                        {fmtNet(v, r.head[4])}
                      </td>
                    );
                  })}
                </tr>
              );
              // the last row of a legal entity is followed by that entity's subtotal
              const le = r.head[0];
              if (g.rows[ri + 1]?.head[0] === le) return [line];
              const mine = g.rows.filter((x) => x.head[0] === le);
              const subtotal = (
                <tr key={`sub:${le}`}>
                  {g.cols.map((c, i) => {
                    // the entity's debit / credit totals for this month, quarter or fiscal year
                    const t = drCrOf(mine, c.key);
                    return (
                      <td
                        key={c.key}
                        style={g.td(c, '#E4E8F0', {
                          height: 'auto', background: '#E4E8F0', borderTop: '1px solid #CBD2E0', borderBottom: '2px solid #CBD2E0',
                          fontSize: '10.5px', fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                          // debits and credits that tie are green, anything left over is red (as in the Total row)
                          color: t === null ? '#232C42' : t.net === 0 ? '#15803D' : '#B42318',
                        })}
                      >
                        {t === null ? (i === 0 ? `Subtotal · ${le}` : '') : drCrCell(t)}
                      </td>
                    );
                  })}
                </tr>
              );
              return [line, subtotal];
            })}
          </tbody>
          <tfoot>
            <tr>
              {g.cols.map((c, i) => {
                // every entity shown: debit / credit totals per month, quarter or fiscal year
                const t = drCrOf(g.rows, c.key);
                return (
                  <td key={c.key} style={g.td(c, '#E4E8F0', { height: 'auto', position: 'sticky', bottom: 0, zIndex: g.freeze && i <= g.cols.findIndex((x) => x.key === g.freeze) ? 4 : 3, background: '#E4E8F0', borderTop: '2px solid #CBD2E0', fontSize: '10.5px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: t === null ? '#232C42' : t.net === 0 ? '#15803D' : '#B42318' })}>
                    {t === null ? (i === 0 ? 'Total' : '') : drCrCell(t)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
        )}
      </div>
    </section>
  );
}

/* ============================ FSLI mapping ============================ */

type Node =
  | { kind: 'grp'; key: string; label: string; kids: Node[] }
  | { kind: 'leaf'; key: string; label: string }
  | { kind: 'sub'; key: string; label: string };

/** the flat headings → the tree, siblings in their saved order */
function toTree(lines: FsliLine[], parentKey: string | null = null): Node[] {
  return lines
    .filter((l) => l.parentKey === parentKey)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => (l.nodeType === 'group'
      ? { kind: 'grp', key: l.lineKey, label: l.label, kids: toTree(lines, l.lineKey) }
      : { kind: l.nodeType === 'line' ? 'leaf' : 'sub', key: l.lineKey, label: l.label }));
}

/** MON_META, design line 8299 */
const MON_META = {
  mon: ['Monetary', '#2C4BD1', 'Monetary — retranslated at the closing rate. Click to switch to non-monetary.'],
  non: ['Non-monetary', '#B42318', 'Non-monetary — translated at the rate on the measurement date. Click to switch to monetary.'],
} as const;
const MON_NEXT = { mon: 'non', non: 'mon' } as const;

/** the unmapped-COA panel's fold toggle — same button as the side navigation's (Sidebar.tsx) */
const POOL_TOGGLE: React.CSSProperties = {
  flex: 'none', width: '24px', height: '24px', borderRadius: '7px', display: 'grid', placeItems: 'center',
  color: '#65708C', background: '#E4E8F0',
  boxShadow: 'inset 1px 1px 3px rgba(166,175,195,.5),inset -1px -1px 3px rgba(255,255,255,.9)',
};

function FsliMapping({ onBack, fsli }: { onBack: () => void; fsli: FsliMappingState }) {
  const { currentUser } = useApp();
  const confirmBy = currentUser.name;
  const { framework: fw, data } = fsli;
  const [poolOpen, setPoolOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [poolQ, setPoolQ] = useState('');
  const [over, setOver] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);

  const lines = data?.lines ?? [];
  const tree = toTree(lines);
  const lineOf = new Map(lines.map((l) => [l.lineKey, l]));
  const accountOf = new Map((data?.accounts ?? []).map((a) => [a.lcoa, a]));
  /** the screen maps an account for every entity; per-entity mappings are saved back untouched */
  const forAll = (data?.mappings ?? []).filter((m) => m.leCode === null);
  const perEntity = (data?.mappings ?? []).filter((m) => m.leCode !== null);
  const mappingOf = new Map(forAll.map((m) => [m.lcoa, m]));
  const map: Record<string, string[]> = {};
  forAll.forEach((m) => { (map[m.lineKey] = map[m.lineKey] ?? []).push(m.lcoa); });
  const mapped = new Set(mappingOf.keys());
  const about = (code: string) => [code, accountOf.get(code)?.description, accountOf.get(code)?.bu].filter(Boolean).join('  ·  ');
  const pool = (fsli.unmapped ?? []).filter((a) => about(a.lcoa).toLowerCase().includes(poolQ.trim().toLowerCase()));
  const displayCodes = pool.map((a) => a.lcoa);

  /** move one or many accounts at once (design: fsliMoveMany, line 5980) */
  const assignMany = (codes: string[], target: string | null) => {
    const moved: CoaMapping[] = !target ? [] : codes.map((lcoa) => {
      // an override that now says the same as the line item is dropped
      const kept = mappingOf.get(lcoa)?.monetary ?? null;
      return { lcoa, leCode: null, lineKey: target, monetary: kept === lineOf.get(target)?.monetary ? null : kept };
    });
    fsli.change({ mappings: [...forAll.filter((m) => !codes.includes(m.lcoa)), ...moved, ...perEntity] });
    setSel([]);
    setAnchor(null);
  };
  const assign = (code: string, target: string | null) => assignMany([code], target);

  /** one account's own classification; null follows the line item */
  const setAccountMonetary = (lcoa: string, monetary: boolean | null) =>
    fsli.change({ mappings: [...forAll.map((m) => (m.lcoa === lcoa ? { ...m, monetary } : m)), ...perEntity] });

  /** click / shift-click range / ctrl-click toggle (design: onTileClick, line 8404) */
  const onTileClick = (code: string) => (e: React.MouseEvent) => {
    if (e.shiftKey && anchor) {
      const a = displayCodes.indexOf(anchor);
      const b = displayCodes.indexOf(code);
      if (a >= 0 && b >= 0) {
        setSel(displayCodes.slice(Math.min(a, b), Math.max(a, b) + 1));
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      setSel((cur) => (cur.includes(code) ? cur.filter((x) => x !== code) : [...cur, code]));
      setAnchor(code);
      return;
    }
    setSel([code]);
    setAnchor(code);
  };

  /** dragging a selected tile carries the whole selection */
  const dragPayload = (code: string) => (sel.includes(code) && sel.length > 1 ? sel : [code]);

  /* ---- presentation order: as saved; subtotals stay at the foot of their group ---- */
  const orderChildren = (nodes: Node[]) => {
    const list = nodes.filter((n) => n.kind !== 'sub');
    return { list, subs: nodes.filter((n) => n.kind === 'sub'), keys: list.map((n) => n.key) };
  };

  /** promote / demote within the parent — swaps with the sibling above or below */
  const move = (keys: string[], key: string, dir: -1 | 1) => () => {
    const a = lineOf.get(key);
    const b = lineOf.get(keys[keys.indexOf(key) + dir]);
    if (!a || !b) return;
    fsli.change({ lines: [{ lineKey: a.lineKey, sortOrder: b.sortOrder }, { lineKey: b.lineKey, sortOrder: a.sortOrder }] });
  };

  /* ---- renaming: double-click a label, or its pencil ---- */
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');
  const startEdit = (key: string, cur: string) => { setEditKey(key); setEditVal(cur); };
  const commitEdit = () => {
    if (!editKey) return;
    const v = editVal.replace(/\s+/g, ' ').trim();
    if (v && v !== lineOf.get(editKey)?.label) fsli.change({ lines: [{ lineKey: editKey, label: v }] });
    setEditKey(null);
  };

  /* ---- the two-column grid: FSLI | mapped COAs, divider resizable ---- */
  const [colW, setColW] = useState(300);
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = colW;
    const mv = (ev: MouseEvent) => setColW(Math.max(200, Math.min(560, w0 + ev.clientX - x0)));
    const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  };
  const [mapQ, setMapQ] = useState('');
  const mf = mapQ.trim().toLowerCase();
  const chipMatch = (id: string) => !mf || about(id).toLowerCase().includes(mf);
  const visible = (n: Node): boolean =>
    !mf ? true : n.kind === 'sub' ? false : n.kind === 'leaf' ? (map[n.key] ?? []).some(chipMatch) : n.kids.some(visible);

  const DIVIDER = '#3B82F6';
  const pad = (depth: number) => 14 + depth * 18;

  const editBox = (
    <input
      value={editVal} autoFocus
      onChange={(e) => setEditVal(e.target.value)}
      onBlur={commitEdit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
        else if (e.key === 'Escape') setEditKey(null);
      }}
      style={{ ...INSET, flex: 1, minWidth: 0, height: '26px', padding: '0 8px', fontSize: '12px', fontWeight: 700, border: `1px solid ${DIVIDER}` }}
    />
  );

  const label = (key: string, text: string, style: React.CSSProperties) =>
    editKey === key ? editBox : (
      <>
        <span onDoubleClick={() => startEdit(key, text)} title="Double-click to rename" style={{ flex: 1, minWidth: 0, cursor: 'text', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...style }}>
          {text}
        </span>
        <button
          type="button" className="fc-btn" onClick={() => startEdit(key, text)} title="Rename" aria-label={`Rename ${text}`}
          style={{ flex: 'none', width: '18px', height: '18px', borderRadius: '5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#9AA3BA' }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
        </button>
      </>
    );

  const arrows = (keys: string[], key: string, text: string, stacked: boolean) => {
    const i = keys.indexOf(key);
    const up = i > 0;
    const dn = i >= 0 && i < keys.length - 1;
    const btn = (on: boolean, dir: -1 | 1) => (
      <button
        type="button" className="fc-btn" disabled={!on} onClick={move(keys, key, dir)}
        title={dir < 0 ? `Promote — move “${text}” up` : `Demote — move “${text}” down`}
        aria-label={dir < 0 ? `Move ${text} up` : `Move ${text} down`}
        style={{
          width: '20px', height: stacked ? '13px' : '20px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '8.5px', lineHeight: 1, color: on ? '#4055C8' : '#C7CCD9', background: on ? '#E4E8F0' : 'transparent',
          cursor: on ? 'pointer' : 'default',
        }}
      >
        {dir < 0 ? '▲' : '▼'}
      </button>
    );
    return (
      <span style={{ flex: 'none', display: 'inline-flex', flexDirection: stacked ? 'column' : 'row', gap: stacked ? '1px' : '3px' }}>
        {btn(up, -1)}{btn(dn, 1)}
      </span>
    );
  };

  const rows: React.ReactNode[] = [];
  const walk = (nodes: Node[], depth: number) => {
    const { list, subs, keys } = orderChildren(nodes);
    [...list, ...subs].forEach((n) => {
      if (!visible(n)) return;

      if (n.kind === 'sub') {
        const text = n.label;
        rows.push(
          <div key={n.key} style={{ display: 'flex', alignItems: 'stretch', borderBottom: '1px solid #DFE3EC', background: 'rgba(219,224,235,.45)' }}>
            <div style={{ flex: 'none', width: `${colW}px`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '6px', padding: `8px 8px 8px ${pad(depth)}px` }}>
              {label(n.key, text, { fontSize: '11.5px', fontWeight: 700, color: '#414B62' })}
            </div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', padding: '8px 14px', borderLeft: `3px solid ${DIVIDER}40`, fontSize: '11px', color: '#9AA3BA', fontStyle: 'italic' }}>
              Subtotal — derived
            </div>
          </div>,
        );
        return;
      }

      const text = n.label;

      if (n.kind === 'grp') {
        const isCol = !mf && collapsed[n.key] === true;
        rows.push(
          <div key={n.key} style={{ display: 'flex', alignItems: 'stretch', borderBottom: '1px solid #DFE3EC', background: depth === 0 ? 'rgba(59,130,246,.07)' : 'rgba(228,232,240,.5)' }}>
            <div style={{ flex: 'none', width: `${colW}px`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '7px', padding: `${depth === 0 ? 11 : 9}px 8px ${depth === 0 ? 11 : 9}px ${pad(depth)}px` }}>
              <button
                type="button" className="fc-btn" onClick={() => setCollapsed((c) => ({ ...c, [n.key]: !isCol }))}
                title={isCol ? 'Expand' : 'Collapse'} aria-expanded={!isCol}
                style={{ flex: 'none', width: '18px', height: '18px', borderRadius: '5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#E4E8F0', boxShadow: '1px 1px 2px rgba(166,175,195,.55),-1px -1px 2px rgba(255,255,255,.95)', color: '#4055C8', fontSize: '12px', fontWeight: 700, lineHeight: 1 }}
              >
                {isCol ? '＋' : '－'}
              </button>
              {label(n.key, text, { fontSize: depth === 0 ? '13.5px' : '12.5px', fontWeight: 700, color: '#232C42' })}
            </div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0 12px', borderLeft: `3px solid ${DIVIDER}40` }}>
              {arrows(keys, n.key, text, false)}
            </div>
          </div>,
        );
        if (!isCol) walk(n.kids, depth + 1);
        return;
      }

      /* ---- leaf: FSLI on the left, its mapped COAs on the right ---- */
      const ids = map[n.key] ?? [];
      const shown = mf ? ids.filter(chipMatch) : ids;
      const isOver = over === n.key;
      const leafCls: 'mon' | 'non' = lineOf.get(n.key)?.monetary === false ? 'non' : 'mon';
      const LM = MON_META[leafCls];
      rows.push(
        <div key={n.key} style={{ display: 'flex', alignItems: 'stretch', borderBottom: '1px solid #DFE3EC', ...(isOver ? { background: 'rgba(59,130,246,.08)' } : null) }}>
          <div style={{ flex: 'none', width: `${colW}px`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '6px', padding: `8px 8px 8px ${pad(depth)}px` }}>
            <button
              type="button" className="fc-btn" onClick={() => fsli.change({ lines: [{ lineKey: n.key, monetary: MON_NEXT[leafCls] === 'mon' }] })}
              title={LM[2]} aria-label={LM[0]}
              style={{ flex: 'none', width: '11px', height: '11px', borderRadius: '50%', background: LM[1], boxShadow: `inset 0 1px 1px rgba(255,255,255,.5),0 0 0 3px ${LM[1]}1F` }}
            />
            {label(n.key, text, { fontSize: '12px', fontWeight: 600, color: '#414B62' })}
            {arrows(keys, n.key, text, true)}
          </div>

          {/* drop zone — the mapped COAs column */}
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(n.key); }}
            onDragLeave={() => setOver((o) => (o === n.key ? null : o))}
            onDrop={(e) => { e.preventDefault(); setOver(null); if (drag) assignMany(dragPayload(drag), n.key); setDrag(null); }}
            style={{
              flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px', padding: '8px 14px',
              borderLeft: `3px solid ${isOver || ids.length ? DIVIDER : `${DIVIDER}40`}`,
              background: isOver ? 'rgba(59,130,246,.1)' : ids.length ? 'transparent' : 'rgba(228,232,240,.35)',
              transition: 'background .12s, border-color .12s',
            }}
          >
            {shown.map((id) => {
              const own = mappingOf.get(id)?.monetary ?? null;
              const cur: 'mon' | 'non' = own === null ? leafCls : own ? 'mon' : 'non';
              const CM = MON_META[cur];
              const ovr = cur !== leafCls;
              const acc = accountOf.get(id);
              return (
                <span
                  key={id} draggable
                  onDragStart={() => setDrag(id)}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  title={about(id)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'grab', maxWidth: '100%', overflow: 'hidden',
                    padding: '4px 5px 4px 8px', borderRadius: '8px', background: '#ECEFF6',
                    border: `1px solid ${ovr ? `${CM[1]}66` : '#CBD6E8'}`,
                    boxShadow: '1px 1px 3px rgba(166,175,195,.4),-1px -1px 3px rgba(255,255,255,.85)',
                    fontSize: '11px', fontWeight: 600, whiteSpace: 'nowrap',
                  }}
                >
                  <button
                    type="button" className="fc-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nx = MON_NEXT[cur];
                      setAccountMonetary(id, nx === leafCls ? null : nx === 'mon');
                    }}
                    title={`${CM[0]} — ${acc?.description ?? id}. Click to switch to ${MON_META[MON_NEXT[cur]][0].toLowerCase()}.${ovr ? ' Overrides the line item classification.' : ''}`}
                    style={{
                      flex: 'none', boxSizing: 'border-box', width: '11px', height: '11px', borderRadius: '50%', background: CM[1],
                      ...(ovr ? { boxShadow: `0 0 0 2px #fff,0 0 0 3.5px ${CM[1]}`, marginRight: '2px' } : { boxShadow: 'inset 0 1px 1px rgba(255,255,255,.5)' }),
                    }}
                  />
                  <b style={{ flex: 'none', fontWeight: 700, color: '#232C42' }}>{id}</b>
                  <span style={{ flex: 1, minWidth: 0, color: '#65708C', overflow: 'hidden', textOverflow: 'ellipsis' }}>{acc?.description}</span>
                  {acc?.bu && <span style={{ flex: 'none', fontSize: '10px', color: '#8A93A8' }}>{acc.bu}</span>}
                  <button
                    type="button" className="fc-btn" onClick={(e) => { e.stopPropagation(); assign(id, null); }} title="Unmap this account"
                    style={{ flex: 'none', width: '16px', height: '16px', borderRadius: '5px', color: '#9AA3BA', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', lineHeight: 1 }}
                  >
                    ×
                  </button>
                </span>
              );
            })}
            {ids.length === 0 && (
              <span style={{ fontSize: '10.5px', color: '#A6AEC2', fontStyle: 'italic', pointerEvents: 'none' }}>Drag COAs here</span>
            )}
          </div>
        </div>,
      );
    });
  };
  walk(tree, 0);

  /* ---- confirm mappings — every account must sit under a line item first ---- */
  const unmappedCount = fsli.unmapped?.length ?? 0;
  const confirmedAt = data?.confirmedAt
    ? new Date(data.confirmedAt).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null;
  const [confirmMsg, setConfirmMsg] = useState<string | null>(null);
  useDismissOnClick(!!confirmMsg, () => setConfirmMsg(null));
  const confirm = () => {
    if (!data) return;
    if (!data.accounts.length) { setConfirmMsg('There are no trial balance accounts to map in this period.'); return; }
    if (unmappedCount > 0) {
      setConfirmMsg(`${unmappedCount} account${unmappedCount === 1 ? ' is' : 's are'} still unmapped — map every COA before confirming.`);
      return;
    }
    setConfirmMsg(null);
    fsli.change({ confirmedBy: confirmBy });
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: '12px' }}>
      {/* hierarchy */}
      <section style={{ ...SECTION, flex: 1, minWidth: 0, borderRadius: '18px', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '16px 18px 14px' }}>
          <button
            type="button" className="fc-h fc-btn" onClick={onBack}
            title="Back to the Financial Data Layer — trial balance and journal entries"
            style={{ ...SOFT_BTN, color: '#3B5BDB' }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 6l-6 6 6 6" />
            </svg>
            Financial Data Layer
          </button>
          <span style={{ fontSize: '15px', fontWeight: 700, color: '#232C42' }}>FSLI Hierarchy</span>
          <span
            title="Every local account must be mapped to a Financial Statement Line Item before it flows to the consolidated faces. Drag accounts from Unmapped COAs onto a line to map them; drag a chip back to unmap. Double-click any label to rename it; ▲ ▼ promote or demote it within its group."
            style={{ flex: 'none', cursor: 'help', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '15px', height: '15px', borderRadius: '50%', background: '#3B5BDB', color: '#fff', fontSize: '9px', fontWeight: 700, fontStyle: 'italic', lineHeight: 1 }}
          >
            i
          </span>
          <span style={{ fontSize: '11.5px', color: '#7A84A0', fontStyle: 'italic' }}>{mapped.size} accounts mapped</span>
          <span
            title="Line items and individual accounts classified as monetary or non-monetary for IAS 21 / ASC 830 translation. Click the dot on a line item to switch it; click the dot on an account chip to override that account."
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '9px', height: '24px', padding: '0 11px', borderRadius: '9px', background: '#E4E8F0',
              boxShadow: 'inset 2px 2px 5px rgba(166,175,195,.45),inset -2px -2px 5px rgba(255,255,255,.9)', fontSize: '10px', fontWeight: 700, color: '#65708C',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: MON_META.mon[1] }} />
              Monetary
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: MON_META.non[1] }} />
              Non-monetary
            </span>
            {forAll.some((m) => m.monetary !== null) && <span style={{ color: '#3B5BDB' }}>{forAll.filter((m) => m.monetary !== null).length} account overrides</span>}
          </span>
          <div style={{ flex: 1 }} />
          <div
            title="Balance Sheet always leads and the Income Statement follows. IFRS presents non-current before current; US GAAP presents current first."
            style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '3px', borderRadius: '9px', background: '#E4E8F0', boxShadow: 'inset 2px 2px 5px rgba(166,175,195,.45),inset -2px -2px 5px rgba(255,255,255,.9)' }}
          >
            {(['US_GAAP', 'IFRS'] as const).map((k) => (
              <button
                key={k} type="button" className="fc-h fc-btn" aria-pressed={fw === k}
                // each framework has its own headings and mapping
                onClick={() => { fsli.setFramework(k); setSel([]); setAnchor(null); setConfirmMsg(null); }}
                style={{
                  height: '24px', padding: '0 11px', borderRadius: '7px', fontSize: '11px', fontWeight: 700,
                  ...(fw === k ? { background: 'linear-gradient(145deg,#3B82F6,#2563EB)', color: '#fff' } : { color: '#7A84A0' }),
                }}
              >
                {k === 'US_GAAP' ? 'US GAAP' : 'IFRS'}
              </button>
            ))}
          </div>
          <button type="button" className="fc-h fc-btn" onClick={() => setCollapsed({})} style={{ ...SOFT_BTN, height: '28px', color: '#3B5BDB' }}>＋ Expand</button>
          <button
            type="button" className="fc-h fc-btn"
            onClick={() => {
              const all: Record<string, boolean> = {};
              const w = (ns: Node[]) => ns.forEach((n) => { if (n.kind === 'grp') { all[n.key] = true; w(n.kids); } });
              w(tree);
              setCollapsed(all);
            }}
            style={{ ...SOFT_BTN, height: '28px', color: '#3B5BDB' }}
          >
            － Collapse
          </button>
          {data?.confirmedBy ? (
            <span
              title={`Confirmed by ${data.confirmedBy} · ${confirmedAt}. Any change to the mapping or hierarchy re-opens it.`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '32px', padding: '0 14px', borderRadius: '9px', fontSize: '12px', fontWeight: 700, color: '#15803D', background: 'rgba(21,128,61,.1)', border: '1px solid rgba(21,128,61,.3)' }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
              Mappings confirmed · {confirmedAt}
            </span>
          ) : (
            <button
              type="button" className="fc-h fc-btn" onClick={confirm}
              title="Lock in the mapping so it flows to the consolidated faces"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '32px', padding: '0 16px', borderRadius: '9px', background: 'linear-gradient(145deg,#3B82F6,#2563EB)', fontSize: '12px', fontWeight: 700, color: '#fff', boxShadow: '2px 2px 8px rgba(37,99,235,.3)' }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
              Confirm mappings
            </button>
          )}
        </div>

        {fsli.saveError && (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 18px 12px', padding: '8px 12px', borderRadius: '10px', background: 'rgba(180,35,24,.08)', border: '1px solid rgba(180,35,24,.3)', fontSize: '11.5px', fontWeight: 600, color: '#B42318' }}>
            <span style={{ flex: 1 }}>Not saved — {fsli.saveError}</span>
            <button type="button" className="fc-btn" onClick={fsli.dismissSaveError} style={{ fontSize: '11px', fontWeight: 700, color: '#B42318' }}>Dismiss</button>
          </div>
        )}

        {confirmMsg && !data?.confirmedBy && (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 18px 12px', padding: '8px 12px', borderRadius: '10px', background: 'rgba(245,158,11,.12)', border: '1px solid rgba(217,119,6,.35)', fontSize: '11.5px', fontWeight: 600, color: '#92400E' }}>
            <span style={{ flex: 1 }}>{confirmMsg}</span>
            <button type="button" className="fc-btn" onClick={() => setConfirmMsg(null)} style={{ fontSize: '11px', fontWeight: 700, color: '#B45309' }}>Dismiss</button>
          </div>
        )}

        {/* column heads — FSLI | blue divider | mapped COAs */}
        <div style={{ display: 'flex', alignItems: 'stretch', borderTop: '1px solid #DFE3EC', borderBottom: '1px solid #CBD2E0', background: '#E4E8F0' }}>
          <span style={{ flex: 'none', boxSizing: 'border-box', width: `${colW}px`, padding: '8px 14px', fontSize: '9.5px', fontWeight: 700, letterSpacing: '.6px', textTransform: 'uppercase', color: '#7A84A0', display: 'flex', alignItems: 'center' }}>
            Financial Statement Line Item
          </span>
          <span onMouseDown={startResize} title="Drag to resize the column" style={{ flex: 'none', width: '9px', marginLeft: '-4px', marginRight: '-5px', cursor: 'col-resize', zIndex: 2 }} />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px', padding: '5px 12px', borderLeft: `3px solid ${DIVIDER}` }}>
            <span style={{ flex: 'none', fontSize: '9.5px', fontWeight: 700, letterSpacing: '.6px', textTransform: 'uppercase', color: '#7A84A0' }}>Mapped COAs</span>
            <div style={{ position: 'relative', flex: 'none', width: '210px', maxWidth: '100%' }}>
              <input
                value={mapQ} onChange={(e) => setMapQ(e.target.value)} placeholder="Filter mapped accounts…"
                style={{ ...INSET, width: '100%', boxSizing: 'border-box', height: '26px', fontSize: '11px', padding: '0 24px 0 9px' }}
              />
              {mf && (
                <button type="button" className="fc-btn" onClick={() => setMapQ('')} aria-label="Clear filter" style={{ position: 'absolute', right: '6px', top: '5px', fontSize: '13px', lineHeight: 1, color: '#9AA3BA' }}>×</button>
              )}
            </div>
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
          {rows}
          {!data && (
            <div role={fsli.loadError ? 'alert' : 'status'} style={{ padding: '30px', textAlign: 'center', fontSize: '12px', color: fsli.loadError ? '#B42318' : '#7A84A0' }}>
              {fsli.loadError ? `Could not load the FSLI mapping — ${fsli.loadError}` : 'Loading the FSLI hierarchy…'}
            </div>
          )}
          {mf && rows.length === 0 && (
            <div style={{ padding: '24px', textAlign: 'center', fontSize: '11.5px', color: '#7A84A0', fontStyle: 'italic' }}>No mapped account matches “{mapQ}”.</div>
          )}
        </div>
      </section>

      {/*
        * dropping a mapped chip back here unmaps it (design `onFsliPoolDrop`, line 8454);
        * the panel folds to a strip with the same toggle as the side navigation
        * (design `onPoolCollapse` / `poolCollapsed`, line 1523)
        */}
      <section
        onDragOver={(e) => { if (drag && mapped.has(drag)) e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); if (drag) assign(drag, null); setDrag(null); setOver(null); }}
        style={{
          ...SECTION, width: poolOpen ? '272px' : '52px', flex: 'none', borderRadius: '18px', overflow: 'hidden',
          transition: 'width .22s ease',
        }}
      >
        {!poolOpen ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', padding: '14px 0' }}>
            <button
              type="button" className="fc-btn" onClick={() => setPoolOpen(true)}
              title="Show unmapped COAs" aria-label="Expand unmapped COAs panel" aria-expanded={false}
              style={POOL_TOGGLE}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
            <span style={{ fontSize: '10px', fontWeight: 700, color: '#B45309', background: 'rgba(245,158,11,.15)', padding: '2px 6px', borderRadius: '6px' }}>
              {pool.length}
            </span>
            <span
              onClick={() => setPoolOpen(true)}
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', cursor: 'pointer', fontSize: '11px', fontWeight: 700, letterSpacing: '.5px', color: '#65708C', whiteSpace: 'nowrap' }}
            >
              Unmapped COAs
            </span>
          </div>
        ) : (
        <>
        <div style={{ padding: '16px 16px 12px', borderBottom: '1px solid #DCE0EB' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ flex: 1, fontSize: '13px', fontWeight: 700, color: '#232C42', whiteSpace: 'nowrap' }}>Unmapped COAs</span>
            <span style={{ fontSize: '10px', fontWeight: 700, color: '#B45309', background: 'rgba(245,158,11,.15)', padding: '2px 8px', borderRadius: '6px' }}>
              {pool.length}
            </span>
            <button
              type="button" className="fc-btn" onClick={() => setPoolOpen(false)}
              title="Collapse panel" aria-label="Collapse unmapped COAs panel" aria-expanded
              style={POOL_TOGGLE}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </div>
          <input
            value={poolQ}
            onChange={(e) => setPoolQ(e.target.value)}
            placeholder="Search accounts…"
            style={{ ...INSET, width: '100%', boxSizing: 'border-box', height: '30px', fontSize: '11.5px', padding: '0 10px', marginTop: '9px' }}
          />
          {sel.length > 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '9px' }}>
              <span style={{ flex: 1, fontSize: '11px', fontWeight: 700, color: '#3B5BDB' }}>
                {sel.length} selected — drag any one to map them together
              </span>
              <button
                type="button" className="fc-btn"
                onClick={() => { setSel([]); setAnchor(null); }}
                style={{ fontSize: '10.5px', fontWeight: 700, color: '#7A84A0' }}
              >
                Clear
              </button>
            </div>
          ) : (
            <div style={{ fontSize: '10px', color: '#8A93A8', fontStyle: 'italic', marginTop: '8px', lineHeight: 1.4 }}>
              Click to select, shift-click for a range, ⌘/Ctrl-click to add. Drag onto a line item to map.
            </div>
          )}
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '10px 12px 16px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
          {pool.map(({ lcoa: code, description, bu }) => {
            const selected = sel.includes(code);
            return (
              <div
                key={code}
                draggable
                onClick={onTileClick(code)}
                title={about(code)}
                onDragStart={() => { if (!selected) { setSel([code]); setAnchor(code); } setDrag(code); }}
                onDragEnd={() => { setDrag(null); setOver(null); }}
                style={{
                  userSelect: 'none', cursor: 'grab', display: 'flex', flexShrink: 0, alignItems: 'baseline', gap: '8px',
                  padding: '8px 11px', borderRadius: '9px',
                  ...(selected
                    ? { background: '#DCE7FB', border: '1px solid #3B82F6', boxShadow: '0 0 0 1px rgba(59,130,246,.4)' }
                    : {
                        background: '#E9ECF3', border: '1px solid #D6DBE8',
                        boxShadow: '1px 1px 3px rgba(166,175,195,.35),-1px -1px 3px rgba(255,255,255,.9)',
                      }),
                }}
              >
                <span style={{ flex: 'none', fontSize: '10px', fontWeight: 700, color: selected ? '#1D4ED8' : '#0F766E' }}>{code}</span>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ fontSize: '10.5px', color: '#65708C', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{description}</span>
                  {bu && <span style={{ fontSize: '9.5px', color: '#9AA3BA', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bu}</span>}
                </span>
              </div>
            );
          })}
          {pool.length === 0 && (
            <div style={{ padding: '30px 8px', textAlign: 'center', fontSize: '11.5px', color: '#15803D', fontStyle: 'italic' }}>
              {!data ? '' : poolQ ? 'No account matches.' : data.accounts.length ? 'Every account is mapped.' : 'No trial balance accounts in this period yet.'}
            </div>
          )}
        </div>
        </>
        )}
      </section>
    </div>
  );
}

/* ============================== screen ============================== */

export default function FinancialDataLayer() {
  const [tab, setTab] = useState<'tb' | 'je' | 'fsli'>('tb');
  const { periodId, currentUser } = useApp();
  // uploads are saved to the selected project period; the queue lives here so it outlives the tab
  const tbUp = useTbUploads(periodId, currentUser.name);
  const journal = useJournal();
  // reloaded after an upload, which can bring new accounts to map
  const fsli = useFsliMapping(periodId, tbUp.savedTick);

  const seg = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '8px 18px', borderRadius: '10px',
    fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap', transition: 'all .16s',
    ...(active
      ? { background: 'linear-gradient(180deg,#3B82F6,#2563EB)', color: '#fff', boxShadow: '0 3px 10px rgba(37,99,235,.45)' }
      : { color: '#8A93A8', background: 'transparent' }),
  });

  return (
    <div
      style={{
        padding: '18px 20px 20px',
        animation: 'fcFade .25s ease',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {tab !== 'fsli' && (
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#232C42', marginBottom: '9px' }}>Financial Data Layer</div>
          <div
            style={{
              display: 'inline-flex', gap: '5px', padding: '5px', borderRadius: '14px', background: '#EDF0F7',
              boxShadow: '3px 3px 9px rgba(166,175,195,.42),-3px -3px 9px rgba(255,255,255,.92)',
            }}
          >
            <button type="button" className="fc-h fc-btn" onClick={() => setTab('tb')} style={seg(tab === 'tb')}>Trial Balance</button>
            <button type="button" className="fc-h fc-btn" onClick={() => setTab('je')} style={seg(tab === 'je')}>Journal Entries</button>
          </div>
        </div>
      )}

      {tab === 'tb' && <TrialBalanceTab onOpenFsli={() => setTab('fsli')} unmapped={fsli.unmapped?.length ?? null} mapping={{ accounts: fsli.data?.accounts.length ?? null, framework: fsli.framework === 'IFRS' ? 'IFRS' : 'US GAAP', error: fsli.loadError }} up={tbUp} />}
      {tab === 'je' && <JournalEntriesTab store={journal} />}
      {tab === 'fsli' && <FsliMapping onBack={() => setTab('tb')} fsli={fsli} />}
    </div>
  );
}
