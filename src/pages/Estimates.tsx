import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Percent, Plus } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { calculateEstimate, canCompareCost } from '../estimator/calc';
import { FIELD_BY_KEY } from '../estimator/fields';
import { requiredInfo, type DefaultRow } from '../estimator/inputs';
import { loadCapacity, strictIssues } from '../estimator/strict';
import { costName, wholeCost, wholeMoney } from '../estimator/tables';
import type { Estimate, Project } from '../lib/models';
import { formatDate, formatNumber, parseNumber, today } from '../lib/format';
import { BackendError } from '../backend/types';
import { Badge, Card, Empty, FormDialog, IconButton, Notice, PageHeader, Ready, TableScroll } from '../components/ui';

const MAX_COMPARE = 3;

export default function Estimates() {
  const { me, backend, tr, lang, typed } = useApp();
  const [selected, setSelected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<Estimate | null>(null);
  const [percents, setPercents] = useState(false);
  const result = useData('estimates', async (b) => {
    const [estimates, projects, rows] = await Promise.all([
      b.select<Estimate>('estimates', { eq: { archived: false }, order: 'updated_at', desc: true }), b.select<Project>('projects'),
      b.rpc<DefaultRow[]>('estimate_defaults'),
    ]);
    const defaults = Object.fromEntries(rows.map((d) => [d.key, d]));
    return Promise.all(estimates.map(async (e) => {
      const result = calculateEstimate(e.inputs);
      // If the capacity cannot be read, the estimate is shown as not checked.
      const capacity = e.soil_report_id ? await loadCapacity(b, e.soil_report_id, e.inputs).catch(() => null) : null;
      const issues = strictIssues({
        inputs: e.inputs, result, capacity, hasReport: Boolean(e.soil_report_id), info: requiredInfo(e.inputs, e.confirmed, defaults), defaults, today: today(),
      });
      return { ...e, project: projects.find((p) => p.id === e.project_id), result, issues };
    }));
  });

  return (
    <div className="space-y-5">
      <PageHeader title={tr('ভবনের এস্টিমেট', 'Building estimates')} subtitle={tr('সেভ করা সব এস্টিমেট', 'All saved estimates')}>
        {me!.role === 'super_admin' && !backend.viewing && <button type="button" className="btn" onClick={() => setPercents(true)}><Percent size={16} aria-hidden />{tr('শতাংশ সেটিং', 'Percentage settings')}</button>}
        <Link to="/estimates/new" className="btn btn-primary"><Plus size={18} aria-hidden />{tr('নতুন এস্টিমেট', 'New estimate')}</Link>
      </PageHeader>
      {percents && <PercentSettings onClose={() => setPercents(false)} />}
      <Ready result={result}>
        {(rows) => {
          const compared = selected.map((id) => rows.find((r) => r.id === id)).filter((r): r is typeof rows[number] => Boolean(r));
          return (
            <>
              {rows.length === 0 && <Empty>{tr('এখনো কোনো এস্টিমেট নেই। ওপরের বোতাম চেপে শুরু করুন।', 'There are no estimates yet. Use the button above to start one.')}</Empty>}
              {rows.length > 1 && <p className="text-sm text-muted">{tr('তুলনা করতে 2 বা 3টি এস্টিমেটে টিক দিন।', 'Tick 2 or 3 estimates to compare them.')}</p>}
              <ul className="grid gap-4 md:grid-cols-2">
                {rows.map((e) => (
                  <li key={e.id} className="card">
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/estimates/${e.id}`} className="min-w-0 hover:text-accent">
                        <h2 className="font-semibold">{e.name}</h2>
                        <p className="text-sm text-muted">{e.ref_no}{e.project && ` · ${typed(e.project.name)}`}</p>
                      </Link>
                      <IconButton icon={Archive} label={tr(`${e.name}: তালিকা থেকে সরান`, `${e.name}: remove from list`)} onClick={() => setRemoving(e)} />
                    </div>
                    <p className="mt-3 text-xs text-muted">{costName(e.result, lang)}</p>
                    <p className="text-2xl font-semibold">{wholeMoney(wholeCost(e.result).total)}</p>
                    <p className="text-sm text-muted">
                      {tr('প্রতি বর্গফুট', 'Per sq ft')} {wholeMoney(e.result.cost.perSqft)} · {formatNumber(e.result.volumes.area.sqft)} {tr('বর্গফুট', 'sq ft')}
                    </p>
                    {e.issues.some((x) => x.level !== 'note') && (
                      <p className="mt-2">
                        <Badge tone={e.issues.some((x) => x.level === 'stop') ? 'bad' : 'warn'}>
                          {tr(`প্রাথমিক হিসাব: ${e.issues.filter((x) => x.level !== 'note').length}টি বিষয় দেখতে হবে`, `Preliminary: ${e.issues.filter((x) => x.level !== 'note').length} points to check`)}
                        </Badge>
                      </p>
                    )}
                    {e.result.cost.pileRateMissing && <p className="mt-2"><Badge tone="warn">{tr('পাইলিংয়ের দর নেই, মোট খরচ কম দেখাচ্ছে', 'No piling rate, so the total is too low')}</Badge></p>}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm">
                      <label className="flex min-h-10 items-center gap-2">
                        <input
                          type="checkbox" className="size-5 accent-accent" checked={selected.includes(e.id)}
                          disabled={!selected.includes(e.id) && compared.length >= MAX_COMPARE}
                          onChange={(x) => setSelected((old) => (x.target.checked ? [...old, e.id] : old.filter((id) => id !== e.id)))}
                        />
                        {tr('তুলনা করুন', 'Compare')}
                      </label>
                      <span className="text-muted">{formatDate(e.updated_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>

              {compared.length > 1 && (
                <Card title={tr('এস্টিমেটের তুলনা', 'Comparison')} subtitle={tr('পার্থক্য প্রথমটির সাথে দেখানো হয়েছে', 'Differences are from the first one')}>
                  <TableScroll>
                    <table className="table">
                      <thead>
                        <tr><th><span className="sr-only">{tr('বিষয়', 'Item')}</span></th>{compared.map((c) => <th key={c.id} className="num min-w-36 whitespace-normal!">{c.name}</th>)}</tr>
                      </thead>
                      <tbody>
                        <CompareRow name={tr('কত তলা', 'Floors')} items={compared} get={(c) => c.inputs.floors} />
                        <CompareRow name={tr('বেডরুম (প্রতি ইউনিট)', 'Bedrooms (per unit)')} items={compared} get={(c) => c.inputs.bedrooms} />
                        <PileRow items={compared} />
                        <CompareRow name={tr('কংক্রিট (ঘনমিটার)', 'Concrete (m³)')} items={compared} get={(c) => formatNumber(c.result.volumes.concreteTotal)} />
                        <CompareRow name={tr('রড (কেজি)', 'Steel (kg)')} items={compared} get={(c) => formatNumber(Math.round(c.result.quantities.total.steel))} />
                        <CompareRow name={tr('ইট (টি)', 'Bricks')} items={compared} get={(c) => formatNumber(c.result.quantities.total.bricks)} />
                        <CompareRow name={tr('কর্মদিবস', 'Working days')} items={compared} get={(c) => c.result.labour.totalDays} />
                      </tbody>
                      <tfoot>
                        <CompareRow name={tr('আংশিক খরচ', 'Partial cost')} items={compared} get={(c) => `${wholeMoney(wholeCost(c.result).total)}${c.result.cost.pileRateMissing ? '*' : ''}`} />
                        <CompareRow
                          name={tr('পার্থক্য', 'Difference')} items={compared}
                          get={(c) => {
                            if (c.id === compared[0].id) return '—';
                            if (!canCompareCost(compared[0].inputs, c.inputs)) return tr('আগে পাইলিংয়ের দর দিন', 'Add piling rates first');
                            const n = wholeCost(c.result).total - wholeCost(compared[0].result).total;
                            return `${n > 0 ? '+' : ''}${wholeMoney(n)}`;
                          }}
                        />
                      </tfoot>
                    </table>
                  </TableScroll>
                  {compared.some((c) => c.result.cost.pileRateMissing) && (
                    <Notice tone="warn" className="mt-3">{tr('* এই মোটে পাইলিং কাজের খরচ নেই, কারণ দর দেওয়া হয়নি।', '* This total leaves out piling work because its rate is missing.')}</Notice>
                  )}
                </Card>
              )}
            </>
          );
        }}
      </Ready>
      {removing && (
        <FormDialog
          title={removing.name} danger saveLabel={tr('তালিকা থেকে সরান', 'Remove from list')} success={tr('তালিকা থেকে সরানো হয়েছে।', 'Removed from the list.')}
          fields={[]} onClose={() => setRemoving(null)} onSave={() => backend.rpc('archive_estimate', { p_id: removing.id })}
        >
          <p className="text-sm">{tr('এস্টিমেটটি আর তালিকায় দেখা যাবে না এবং বদলানো যাবে না। এর রেকর্ড থেকে যাবে।', 'This estimate will no longer be in the list and cannot be changed. Its record is kept.')}</p>
        </FormDialog>
      )}
    </div>
  );
}

type Item = Estimate & { result: ReturnType<typeof calculateEstimate> };

function CompareRow({ name, items, get }: { name: string; items: Item[]; get: (c: Item) => string | number }) {
  return <tr><td>{name}</td>{items.map((c) => <td key={c.id} className="num whitespace-normal!">{get(c)}</td>)}</tr>;
}

function PileRow({ items }: { items: Item[] }) {
  const { tr, lang } = useApp();
  return <CompareRow name={tr('পাইলের ধরন', 'Pile type')} items={items} get={(c) => FIELD_BY_KEY.pileType.options![c.inputs.pileType][lang]} />;
}

/** The waste and labour percentages that every new estimate starts with. Each estimate can still change its own. */
function PercentSettings({ onClose }: { onClose: () => void }) {
  const { backend, tr } = useApp();
  const result = useData('percent-settings', (b) => b.rpc<DefaultRow[]>('estimate_defaults'));
  const value = (key: string) => String(result.data?.find((d) => d.key === key)?.value ?? '');
  if (!result.data) return null;
  return (
    <FormDialog
      title={tr('অপচয় ও শ্রমিকের শতাংশ', 'Waste and labour percentages')} onClose={onClose}
      success={tr('সেভ হয়েছে। নতুন এস্টিমেটে এই শতাংশ থাকবে।', 'Saved. New estimates will use these percentages.')}
      initial={{ waste: value('waste'), labour: value('labourPct') }}
      fields={[
        { name: 'waste', label: tr('মালামালে অপচয় (%)', 'Waste on materials (%)'), type: 'number', required: true, hint: tr('0 থেকে 20। শুরুতে 5%।', '0 to 20. It starts at 5%.') },
        { name: 'labour', label: tr('শ্রমিক ও অন্যান্য খরচ (%)', 'Labour and other costs (%)'), type: 'number', required: true, hint: tr('মালামালের খরচের ওপর, 0 থেকে 100। শুরুতে 15%।', 'On the cost of materials, 0 to 100. It starts at 15%.') },
      ]}
      onSave={async (v) => {
        const waste = parseNumber(v.waste);
        const labour = parseNumber(v.labour);
        if (waste === null || waste < 0 || waste > 20 || labour === null || labour < 0 || labour > 100) throw new BackendError('invalid_value');
        await backend.rpc('set_estimate_default', { p_key: 'waste', p_change: { value: waste } });
        await backend.update('rates', { key: 'labour' }, { value: labour });
      }}
    >
      <p className="text-sm text-muted">{tr('সেভ করা এস্টিমেট বদলাবে না। সেগুলোতে নতুন শতাংশ চাইলে এস্টিমেটের খরচের অংশে "বদলান" চাপুন।', 'Saved estimates do not change. To use the new percentages in one, press "Change" in its cost section.')}</p>
    </FormDialog>
  );
}
