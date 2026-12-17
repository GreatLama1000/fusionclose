import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { monthLabel, TB_TEXT_COLUMNS } from '../services/tbColumns';
import type { ParsedTbFile } from '../services/tbFileParser';
import type { TbUploads } from './TbUpload';

/**
 * The review pop-up of Upload TB: every row read from the file, and the Save button that writes them to the
 * trial balance table. Opens by itself for each file waiting in the "review" stage, one at a time.
 */

const PAGE = 200;

const amount = (n: number | undefined) =>
  n === undefined ? '' : n < 0
    ? `(${(-n).toLocaleString('en-US', { maximumFractionDigits: 2 })})`
    : n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** the trial balances in the file whose lines do not net to nil */
const outOfBalance = (parsed: ParsedTbFile) =>
  parsed.balances
    .filter((b) => Math.round(b.lines.reduce((s, l) => s + (l.amount ?? 0), 0) * 100) !== 0)
    .map((b) => (b.tbPeriod ? `${b.leCode} ${monthLabel(b.tbPeriod)}` : b.leCode));

const BTN: React.CSSProperties = { height: '34px', padding: '0 18px', borderRadius: '9px', fontSize: '12px', fontWeight: 700 };
const TH: React.CSSProperties = {
  position: 'sticky', top: 0, background: '#E4E8F0', borderBottom: '1px solid #CBD2E0', padding: '8px 10px',
  fontSize: '9.5px', fontWeight: 700, letterSpacing: '.45px', textTransform: 'uppercase', color: '#65708C', whiteSpace: 'nowrap',
};
const TD: React.CSSProperties = { borderBottom: '1px solid #E1E5EF', padding: '6px 10px', fontSize: '11px', color: '#333D55', whiteSpace: 'nowrap' };

export function TbReview({ up, onSaved }: { up: TbUploads; onSaved: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const job = up.jobs.find((j) => j.id === openId);
  const waiting = up.jobs.find((j) => j.stage === 'review');

  // open the next file waiting for review once nothing is on screen
  useEffect(() => {
    if (!job && waiting) { setOpenId(waiting.id); setPage(0); }
  }, [job, waiting]);

  const parsed = job ? up.parsedFiles.current[job.id] : undefined;
  if (!job || !parsed) return null;

  const periods = parsed.months.length ? parsed.months : [''];
  const headers = [...TB_TEXT_COLUMNS, ...(parsed.months.length ? parsed.months.map(monthLabel) : [job.period])];
  const pages = Math.ceil(parsed.rows.length / PAGE);
  const off = outOfBalance(parsed);
  const saving = job.stage === 'mapping';
  const done = job.stage === 'ready' || job.stage === 'failed';

  const save = async () => {
    if (await up.save(job.id)) { setOpenId(null); onSaved(); }
  };
  const discard = () => { up.remove(job.id); setOpenId(null); };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(35,44,66,.45)', display: 'grid', placeItems: 'center', padding: '24px' }}>
      <div
        role="dialog" aria-modal="true" aria-label="Review the uploaded trial balance"
        style={{ width: 'min(1200px,100%)', maxHeight: '100%', display: 'flex', flexDirection: 'column', gap: '12px', background: '#F1F3F9', borderRadius: '16px', padding: '18px', boxShadow: '0 24px 60px rgba(30,40,70,.4)', boxSizing: 'border-box' }}
      >
        <div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#232C42' }}>Review before saving — {job.name}</div>
          <div style={{ fontSize: '11.5px', color: '#7A84A0', marginTop: '3px' }}>
            {job.notes[0]} · {parsed.balances.length} trial balance{parsed.balances.length === 1 ? '' : 's'} to save.
            Saving replaces any trial balance already held for the same entity and period.
          </div>
          {off.length > 0 && !done && (
            <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#B45309', marginTop: '5px' }}>
              Out of balance: {off.slice(0, 8).join(', ')}{off.length > 8 ? ` and ${off.length - 8} more` : ''}
            </div>
          )}
        </div>

        {(done || (job.stage === 'review' && job.failures)) && (
          <div role="alert" style={{ fontSize: '12px', fontWeight: 600, color: '#B42318', maxHeight: '110px', overflow: 'auto' }}>
            {job.stage === 'ready' ? 'Some trial balances were saved, but not these:' : 'Nothing was saved.'}
            {job.failures?.map((f) => <div key={f}>{f}</div>)}
          </div>
        )}

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid #DCE0EB', borderRadius: '10px', background: '#fff' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: '100%' }}>
            <thead>
              <tr>{headers.map((h, i) => <th key={h} style={{ ...TH, textAlign: i < TB_TEXT_COLUMNS.length ? 'left' : 'right' }}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {parsed.rows.slice(page * PAGE, (page + 1) * PAGE).map((r, i) => (
                <tr key={page * PAGE + i}>
                  {[r.leCode, r.lcoa, r.description, r.bu, r.currency].map((v, c) => <td key={TB_TEXT_COLUMNS[c]} style={TD}>{v}</td>)}
                  {periods.map((m) => (
                    <td key={m} style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: (r.amounts[m] ?? 0) < 0 ? '#B42318' : '#333D55' }}>
                      {amount(r.amounts[m])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {pages > 1 && (
            <>
              <button type="button" className="fc-btn" disabled={page === 0} onClick={() => setPage(page - 1)} style={{ ...BTN, background: '#E4E8F0', color: page === 0 ? '#9AA3BA' : '#333D55' }}>Previous</button>
              <span style={{ fontSize: '11px', color: '#7A84A0' }}>
                Rows {page * PAGE + 1}–{Math.min((page + 1) * PAGE, parsed.rows.length)} of {parsed.rows.length.toLocaleString('en-US')}
              </span>
              <button type="button" className="fc-btn" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} style={{ ...BTN, background: '#E4E8F0', color: page >= pages - 1 ? '#9AA3BA' : '#333D55' }}>Next</button>
            </>
          )}
          <div style={{ flex: 1 }} />
          {done ? (
            <button type="button" className="fc-h fc-btn" onClick={() => setOpenId(null)} style={{ ...BTN, background: '#E4E8F0', color: '#333D55' }}>Close</button>
          ) : (
            <>
              <button type="button" className="fc-h fc-btn" onClick={discard} disabled={saving} style={{ ...BTN, background: '#E4E8F0', color: '#65708C' }}>Cancel</button>
              <button type="button" className="fc-h fc-btn" onClick={save} disabled={saving} style={{ ...BTN, color: '#fff', background: 'linear-gradient(145deg,#3B82F6,#2563EB)', opacity: saving ? 0.6 : 1 }}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
