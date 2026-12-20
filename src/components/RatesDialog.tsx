/** Lets an admin enter every material price in one place, with its source and date. */
import { useState } from 'react';
import { useApp, useData } from '../context/App';
import { formatDate, formatDateTime, formatNumber, parseNumber, today } from '../lib/format';
import { Dialog, Notice, Ready } from './ui';

interface RateDb { key: string; label_bn: string; label_en: string; unit_bn: string; unit_en: string; value: number; status: string; source_bn: string; source_en: string; price_date: string | null; active: boolean }
/** One saved value of a rate (rate_versions, kept on every change since 2026-12-20). */
interface RateVersion { id: number; key: string; value: number; price_date: string | null; set_by_name: string; set_at: string }
interface Edit { value: string; source: string; date: string; checked: boolean }

export default function RatesDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { tr } = useApp();
  const result = useData('rates-dialog', (b) => b.select<RateDb>('rates', { order: 'sort' }));
  return (
    <Dialog title={tr('দর, উৎস ও তারিখ দিন', 'Enter rates, sources and dates')} onClose={onClose}>
      <Ready result={result}>{(rates) => <RatesForm rates={rates.filter((r) => r.active)} onClose={onClose} onSaved={onSaved} />}</Ready>
    </Dialog>
  );
}

function RatesForm({ rates, onClose, onSaved }: { rates: RateDb[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { backend, tr, lang, label, notify, explain, refresh } = useApp();
  const start = (r: RateDb): Edit => ({
    value: String(Number(r.value)), source: lang === 'bn' ? r.source_bn : r.source_en, date: r.price_date ?? '', checked: r.status === 'confirmed',
  });
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const of = (r: RateDb) => edits[r.key] ?? start(r);
  // Every earlier value of every rate, newest first (the owner's order of 2026-12-20).
  const versions = useData('rate-versions', (b) => b.select<RateVersion>('rate_versions', { eq: { kind: 'rate' }, order: 'set_at', desc: true })).data ?? [];
  const set = (r: RateDb, patch: Partial<Edit>) => setEdits((old) => {
    const now = old[r.key] ?? start(r);
    const next = { ...now, ...patch };
    // A different price has not been checked yet.
    // A new price is today's price unless another date is chosen.
    if ('value' in patch && patch.value !== now.value) { next.checked = false; if (!('date' in patch)) next.date = today(); }
    return { ...old, [r.key]: next };
  });

  async function save() {
    const changed = rates.filter((r) => edits[r.key] && JSON.stringify(edits[r.key]) !== JSON.stringify(start(r)));
    for (const r of changed) {
      const e = of(r);
      const value = parseNumber(e.value);
      const problem = value === null || !Number.isFinite(value) || value <= 0 ? tr('সঠিক দর দিন।', 'Enter a valid rate.')
        : !e.source.trim() ? tr('কোথা থেকে দর পেয়েছেন লিখুন।', 'Enter where the rate came from.')
          : e.date > today() ? tr('তারিখ আজকের পরে হতে পারে না।', 'The date cannot be in the future.')
            : e.checked && !e.date ? tr('যাচাই করা দরের তারিখ দিন।', 'A checked rate needs a date.') : null;
      if (problem) { setError(`${label(r)}: ${problem}`); return; }
    }
    setBusy(true);
    setError(null);
    let name = '';
    try {
      for (const r of changed) {
        const e = of(r);
        name = label(r);
        const source = e.source.trim();
        const sameSource = source === start(r).source;
        await backend.update('rates', { key: r.key }, {
          value: parseNumber(e.value), price_date: e.date || null, status: e.checked ? 'confirmed' : 'example',
          ...(sameSource ? {} : { source_bn: source, source_en: source }),
        });
      }
      await onSaved();
      refresh();
      notify(changed.length ? tr('দর সেভ হয়েছে, আর এই এস্টিমেটেও বসেছে।', 'Rates saved, and used in this estimate.') : tr('এখনকার দর এই এস্টিমেটে বসেছে।', 'This estimate now uses the current rates.'));
      onClose();
    } catch (e) {
      refresh(); // the rates before this one may already be saved
      setError(`${name ? `${name}: ` : ''}${explain(e)}`);
      setBusy(false);
    }
  }

  return (
    <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
      <Notice>{tr('দোকান বা ঠিকাদারের লিখিত দর দেখে বসান। নতুন সব এস্টিমেটেও এই দর ব্যবহার হবে। উৎসে ফোন নম্বর লিখবেন না।', 'Use written prices from suppliers or the contractor. New estimates will use these rates too. Do not enter phone numbers in the source.')}</Notice>
      <ul className="divide-y divide-line">
        {rates.map((r) => {
          const e = of(r);
          const id = `rate-${r.key}`;
          const unit = lang === 'bn' ? r.unit_bn : r.unit_en;
          return (
            <li key={r.key} className="grid gap-x-3 gap-y-2 py-3 sm:grid-cols-[1fr_1fr]">
              <p className="font-semibold sm:col-span-2">{label(r)} <span className="font-normal text-muted">({unit}; {tr('এখন', 'now')} {formatNumber(Number(r.value))})</span></p>
              <label className="text-sm" htmlFor={`${id}-value`}>{tr('দর', 'Rate')}
                <input id={`${id}-value`} className="input mt-1" inputMode="decimal" autoComplete="off" value={e.value} onChange={(x) => set(r, { value: x.target.value })} /></label>
              <label className="text-sm" htmlFor={`${id}-date`}>{tr('দরের তারিখ', 'Price date')}
                <input id={`${id}-date`} className="input mt-1" type="date" max={today()} value={e.date} onChange={(x) => set(r, { date: x.target.value })} /></label>
              <label className="text-sm sm:col-span-2" htmlFor={`${id}-source`}>{tr('কোথা থেকে পেয়েছেন', 'Where it came from')}
                <input id={`${id}-source`} className="input mt-1" maxLength={200} value={e.source} onChange={(x) => set(r, { source: x.target.value })} /></label>
              <label className="flex min-h-10 items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={e.checked} onChange={(x) => set(r, { checked: x.target.checked })} />
                {tr('লিখিত দরের সাথে মিলিয়ে দেখেছি', 'I checked this against a written price')}
              </label>
              <RateHistory rows={versions.filter((v) => v.key === r.key)} />
            </li>
          );
        })}
      </ul>
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>{tr('বাতিল', 'Cancel')}</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{tr('সেভ করে এখানে বসান', 'Save and use here')}</button>
      </div>
    </form>
  );
}

/** The earlier values of one rate: value, price date, who set it and when. */
function RateHistory({ rows }: { rows: RateVersion[] }) {
  const { tr } = useApp();
  return (
    <details className="text-sm sm:col-span-2" data-rate-history>
      <summary className="cursor-pointer text-accent">{tr(`দরের ইতিহাস (${rows.length}টি)`, `Price history (${rows.length})`)}</summary>
      {rows.length === 0 ? <p className="mt-1 text-muted">{tr('এখনো কোনো পরিবর্তন নেই।', 'No changes yet.')}</p> : (
        <div className="mt-1 overflow-x-auto">
          <table className="table">
            <thead><tr><th className="num">{tr('দর', 'Rate')}</th><th>{tr('দরের তারিখ', 'Price date')}</th><th>{tr('কে বসিয়েছেন', 'Set by')}</th><th>{tr('কখন', 'When')}</th></tr></thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.id}>
                  <td className="num">{formatNumber(Number(v.value))}</td>
                  <td>{v.price_date ? formatDate(v.price_date) : tr('দেওয়া হয়নি', 'Not given')}</td>
                  <td>{v.set_by_name === 'system' ? tr('অ্যাপের শুরুর দর', 'The app’s starting rate') : v.set_by_name}</td>
                  <td>{formatDateTime(v.set_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
