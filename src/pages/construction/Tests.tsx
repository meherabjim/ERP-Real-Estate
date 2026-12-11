/** Quality tests on site: when each test is due, and every result checked against the engineer's limit. */
import { Plus, Undo2 } from 'lucide-react';
import { Badge, Card, Empty, IconButton, Notice, Ready, TableScroll } from '../../components/ui';
import { useApp, useData } from '../../context/App';
import { TEST_KINDS, TEST_UNITS, type BuildTest } from '../../lib/build';
import { formatDate, formatNumber } from '../../lib/format';
import type { TabProps } from './shared';

/** When each test is usually done. A general guide; the structural engineer's specification comes first. */
const GUIDE: [string, string, string][] = [
  ['slump',
    'প্রতিটি ঢালাইয়ের শুরুতে, আর মিক্সার বা রেডিমিক্সের প্রতিটি গাড়ি বদলালে। সাধারণত ৭৫–১০০ মিমি; পাম্পে ঢালাই হলে প্রকৌশলী বেশি দিতে পারেন। বেশি পানি দিয়ে স্লাম্প বাড়ানো যাবে না।',
    'At the start of every pour, and for each mixer batch or ready-mix truck. Usually 75–100 mm; the engineer may allow more for pumped concrete. Never add water to raise the slump.'],
  ['concrete',
    'পাইল, পাইল ক্যাপ, কলাম ও প্রতিটি ছাদের ঢালাইয়ে এক সেট নমুনা (কমপক্ষে ৩টি কিউব বা সিলিন্ডার), বড় ঢালাইয়ে বেশি। ৭ দিনেরটা শুধু আগাম ইঙ্গিত (সাধারণত নকশার শক্তির প্রায় ৬৫%); ২৮ দিনের গড় নকশার শক্তির সমান বা বেশি হতে হবে।',
    'One set of samples (at least 3 cubes or cylinders) for piles, pile caps, columns and every slab, more for large pours. The 7-day result is only an early sign (usually about 65% of the design strength); the 28-day average must reach the design strength.'],
  ['rebar',
    'প্রতিটি চালান ও প্রতিটি মাপের রডের নমুনা ল্যাবে। ইল্ড শক্তি গ্রেডের সমান বা বেশি হতে হবে (যেমন ৫০০ গ্রেডে কমপক্ষে ৫০০), সাথে ওজন ও প্রসারণ দেখুন।',
    'Samples from every delivery and every bar size go to a laboratory. The yield strength must reach the grade (at least 500 for grade 500), and check the weight and elongation too.'],
  ['pile_load',
    'পাইলিং শুরুর পর নকশায় বলা পাইলে, সাধারণত কাজের ভারের ২ গুণ পর্যন্ত চাপ দিয়ে। কতটা বসে যাওয়া চলবে, তা প্রকৌশলী ঠিক করবেন।',
    'On the piles named in the design after piling starts, usually loaded to twice the working load. The engineer sets how much settlement is allowed.'],
  ['brick',
    'ইটের প্রতিটি নতুন সাপ্লায়ার বা ভাটার চালানে কয়েকটি ইট ল্যাবে। পানি শোষণও দেখুন; ভালো প্রথম শ্রেণির ইট বাজানো যায় ও ভাঙা মুখ একরকম লাল।',
    'A few bricks from every new supplier or kiln go to a laboratory. Check water absorption too; good first-class bricks ring when struck and are evenly red when broken.'],
];

export function Tests({ data, admin, canEdit, open }: TabProps) {
  const { tr, pair, lang } = useApp();
  const id = data.project.id;
  const result = useData(`build-tests-${id}`, (b) => b.select<BuildTest>('build_tests', { eq: { project_id: id }, order: 'day', desc: true }));
  const work = data.plan.work;
  const limits = (t: BuildTest) => [t.lowest !== null ? tr(`কমপক্ষে ${formatNumber(t.lowest)}`, `at least ${formatNumber(t.lowest)}`) : '',
    t.highest !== null ? tr(`সর্বোচ্চ ${formatNumber(t.highest)}`, `at most ${formatNumber(t.highest)}`) : ''].filter(Boolean).join(', ');
  return (
    <div className="space-y-5">
      <Ready result={result}>
        {(tests) => {
          const live = tests.filter((t) => !t.cancelled_at);
          const failed = live.filter((t) => !t.passed);
          return (
            <Card
              title={tr('মান পরীক্ষার ফলাফল', 'Quality test results')}
              subtitle={tr(`${live.length}টি পরীক্ষা · ${failed.length}টি সীমার বাইরে`, `${live.length} ${live.length === 1 ? 'test' : 'tests'} · ${failed.length} outside the limit`)}
              action={canEdit && work ? <button type="button" className="btn btn-primary" onClick={() => open({ kind: 'test', key: crypto.randomUUID() })}><Plus size={16} aria-hidden />{tr('ফলাফল যোগ করুন', 'Add a result')}</button> : undefined}
            >
              {failed.length > 0 && (
                <Notice tone="bad" className="mb-3">{tr('কিছু ফলাফল সীমার বাইরে। পরের ধাপের কাজ চালানোর আগে কাঠামো প্রকৌশলীকে জানান; তিনি আবার পরীক্ষা বা কোর টেস্টের কথা বলতে পারেন।',
                  'Some results are outside the limit. Tell the structural engineer before going on; they may ask for a retest or a core test.')}</Notice>
              )}
              {!tests.length && <Empty>{tr('এখনো কোনো পরীক্ষার ফলাফল লেখা হয়নি।', 'No test results have been recorded yet.')}</Empty>}
              {tests.length > 0 && (
                <TableScroll>
                  <table className="table min-w-[48rem]">
                    <thead><tr>
                      <th>{tr('তারিখ', 'Date')}</th><th>{tr('পরীক্ষা', 'Test')}</th><th>{tr('নমুনা কোথা থেকে', 'Sample from')}</th>
                      <th className="num">{tr('ফলাফল', 'Result')}</th><th>{tr('সীমা', 'Limit')}</th><th>{tr('অবস্থা', 'Status')}</th><th><span className="sr-only">{tr('কাজ', 'Actions')}</span></th>
                    </tr></thead>
                    <tbody>
                      {tests.map((t) => (
                        <tr key={t.id} className={t.cancelled_at ? 'text-muted line-through' : ''}>
                          <td>{formatDate(t.day)}</td>
                          <td>{pair(TEST_KINDS[t.kind])}{t.age_days !== null && <span className="block text-xs text-muted">{tr(`${t.age_days} দিনের নমুনা`, `${t.age_days}-day sample`)}</span>}</td>
                          <td>{t.part}{t.lab && <span className="block text-xs text-muted">{t.lab}</span>}{t.note && <span className="block text-xs text-muted">{t.note}</span>}</td>
                          <td className="num">{formatNumber(t.result)} {pair(TEST_UNITS[t.kind])}</td>
                          <td>{limits(t)}</td>
                          <td>{t.cancelled_at ? <Badge>{tr('বাতিল', 'Cancelled')}</Badge>
                            : t.passed ? <Badge tone="good">{tr('ঠিক আছে', 'Passed')}</Badge>
                            : t.kind === 'concrete' && t.age_days !== null && t.age_days < 28 ? <Badge tone="warn">{tr('কম, ২৮ দিনে দেখুন', 'Low, see 28 days')}</Badge>
                            : <Badge tone="bad">{tr('সীমার বাইরে', 'Outside the limit')}</Badge>}</td>
                          <td>{admin && canEdit && !t.cancelled_at && (
                            <IconButton icon={Undo2} label={tr(`${formatDate(t.day)}: বাতিল করুন`, `${formatDate(t.day)}: cancel`)} onClick={() => open({ kind: 'cancel_test', id: t.id, name: formatDate(t.day) })} />
                          )}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Card>
          );
        }}
      </Ready>
      <Card title={tr('কোন পরীক্ষা কখন', 'Which test, and when')} subtitle={tr('সাধারণ নিয়ম; কাঠামো প্রকৌশলীর নির্দেশ আগে মানুন', 'A general guide; the structural engineer’s instructions come first')}>
        <ul className="space-y-2 text-sm">
          {GUIDE.map(([kind, bn, en]) => <li key={kind}><b className="font-semibold">{pair(TEST_KINDS[kind])}:</b> {lang === 'en' ? en : bn}</li>)}
        </ul>
      </Card>
    </div>
  );
}
