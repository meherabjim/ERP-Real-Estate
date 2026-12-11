/**
 * A soil report as a short summary, for print and PDF: what was found, what the numbers mean, the pile capacity,
 * the checks and the questions, and how to read any soil report. The data file of the report is kept separately.
 */
import { useEffect, type ReactNode } from 'react';
import { useApp } from '../context/App';
import { formatDate, formatNumber, today } from '../lib/format';
import { KN, LAB_TYPES, PILE_NAMES, SOIL_NAMES, UNIT_NAMES, type Finding, type LoadTest, type Question, type SoilDoc, type SoilReport } from '../soil/model';
import { holeSummary, READING_STEPS, sptGrade } from '../soil/summary';
import type { SizeResult } from '../pages/soil/shared';
import { useCompany } from '../lib/company';

function Part({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="mt-4">
      <h2 className="report-heading mb-2 flex items-center gap-2.5 font-bold text-ink">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-night text-[8.5pt] text-white">{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

/** The steps for reading a soil report. Shown on the page and printed at the end of the summary. */
export function ReadingSteps() {
  const { pair } = useApp();
  return (
    <ol className="grid gap-3 text-sm sm:grid-cols-2">
      {READING_STEPS.map((s) => (
        <li key={s.title[1]} className="break-inside-avoid">
          <b className="font-semibold">{pair(s.title)}</b>
          <p className="text-muted">{pair(s.text)}</p>
        </li>
      ))}
    </ol>
  );
}

export function SoilSummary({ report, doc, title, sizes, tests, questions, findings }: {
  report: SoilReport; doc: SoilDoc; title: string; sizes: SizeResult[]; tests: LoadTest[]; questions: Question[]; findings: Finding[];
}) {
  const { tr, pair, lang } = useApp();
  const company = useCompany();
  const m = tr('মিটার', 'm');
  const kn = pair(UNIT_NAMES.kN);
  const n1 = (x: number) => formatNumber(Math.round(x * 10) / 10);
  const holes = doc.boreholes.map((h) => holeSummary(h, doc.groundwater_m));
  const labs = [...new Set(doc.boreholes.flatMap((h) => h.labs.map((l) => l.test_type)))];
  // The report's own conclusion first, then the sizes the database can check.
  const checked = sizes.filter((s) => s.capacity.complete).sort((a, b) => a.diameter_m - b.diameter_m || a.depth_m - b.depth_m);
  const both = (bn: string, en: string) => (lang === 'en' ? en || bn : bn);

  useEffect(() => {
    let old = '';
    const before = () => { old = document.title; document.title = `${title} - ${today()}`; };
    const after = () => { if (old) document.title = old; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, [title]);

  const facts: [string, string][] = [
    [tr('জমির ঠিকানা', 'Site address'), report.site_name || '—'],
    [tr('মাটি পরীক্ষার প্রতিষ্ঠান', 'Soil consultant'), report.consultant || tr('রিপোর্টে লেখা নেই', 'Not in the report')],
    [tr('প্রকৌশলী ও লাইসেন্স', 'Engineer and licence'), [report.engineer_name, report.license_no].filter(Boolean).join(', ') || tr('রিপোর্টে লেখা নেই', 'Not in the report')],
    [tr('রিপোর্টের তারিখ', 'Report date'), report.report_date ? formatDate(report.report_date) : tr('রিপোর্টে লেখা নেই', 'Not in the report')],
    [tr('কত তলার জন্য', 'For how many floors'), report.storeys ? String(report.storeys) : tr('রিপোর্টে লেখা নেই', 'Not in the report')],
    [tr('সই', 'Signature'), report.signature_status === 'signed' ? tr('সই করা রিপোর্ট গ্রহণ করা হয়েছে', 'Signed report accepted') : tr('সই যাচাই হয়নি', 'Signature not checked')],
    [tr('বোরহোল', 'Boreholes'), tr(`${doc.boreholes.length}টি`, String(doc.boreholes.length))],
    [tr('নিরাপত্তা গুণক (কাদা / বালি)', 'Safety factor (clay / sand)'), `${report.fs_clay ?? '—'} / ${report.fs_sand ?? '—'}`],
  ];

  return (
    <article className="estimate-report print-only">
      <header className="rounded-lg bg-night p-4 text-white">
        <p className="text-[8pt] tracking-widest text-white/70 uppercase">{company.name} · {tr('মাটির রিপোর্টের সারসংক্ষেপ', 'Soil report summary')}</p>
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-sm text-white/80">{report.ref_no} · {formatDate(today())}</p>
      </header>
      <p className="mt-3 rounded-md border border-line p-2 font-semibold">{tr(
        'এটি রিপোর্টের সহজ সারসংক্ষেপ, মূল রিপোর্টের বদলে নয়। পাইল ও ফাউন্ডেশনের নকশা লাইসেন্সপ্রাপ্ত প্রকৌশলী করবেন।',
        'This is a plain summary of the report, not a replacement for it. A licensed engineer designs the piles and foundation.',
      )}</p>

      <Part n={1} title={tr('রিপোর্টের তথ্য', 'Report details')}>
        <dl className="grid grid-cols-4 gap-x-4 gap-y-2">
          {facts.map(([name, value]) => <div key={name}><dt className="text-muted">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
      </Part>

      <Part n={2} title={tr('এক নজরে মাটি', 'The soil at a glance')}>
        <table className="table">
          <thead><tr>
            <th>{tr('বোরহোল', 'Borehole')}</th><th className="num">{tr('গভীরতা', 'Depth')}</th><th className="num">{tr('পানির স্তর', 'Water level')}</th>
            <th className="num">{tr('শক্ত মাটি শুরু', 'Firm ground from')}</th><th>{tr('সবচেয়ে দুর্বল SPT', 'Weakest SPT')}</th>
          </tr></thead>
          <tbody>
            {holes.map((h) => (
              <tr key={h.code}>
                <td>{h.code}</td><td className="num">{n1(h.depth)} {m}</td>
                <td className="num">{h.water === null ? '—' : `${n1(h.water)} ${m}`}</td>
                <td className="num">{h.firm === null ? tr('পাওয়া যায়নি', 'Not reached') : `${n1(h.firm)} ${m}`}</td>
                <td>{h.weakest ? tr(`${n1(h.weakest.depth_m)} মিটারে N = ${h.weakest.n_field} (${pair(SOIL_NAMES[h.weakest.soil])}, ${sptGrade(h.weakest.n_field, h.weakest.soil).name[0]})`,
                  `N = ${h.weakest.n_field} at ${n1(h.weakest.depth_m)} m (${pair(SOIL_NAMES[h.weakest.soil]).toLowerCase()}, ${sptGrade(h.weakest.n_field, h.weakest.soil).name[1]})`) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="mt-2 list-disc space-y-0.5 ps-5 text-xs">
          <li>{tr('শক্ত মাটি: মাঝারি ঘন বালি (N 10 বা বেশি) বা শক্ত কাদা (N 8 বা বেশি), আর তার নিচে সবকিছু। এর ওপরের মাটি ভবনের ভার নিতে পারে না, তাই পাইল এর নিচে যাবে।',
            'Firm ground: medium dense sand (N 10 or more) or stiff clay (N 8 or more), and everything below. The soil above cannot carry the building, so piles go below it.')}</li>
          {holes.some((h) => h.loose.length > 0) && <li className="font-semibold text-bad">{tr(
            `পানির নিচে আলগা বালি আছে (${holes.filter((h) => h.loose.length).map((h) => `${h.code}: ${h.loose.map((s) => n1(s.depth_m)).join(', ')} মিটার`).join('; ')})। ভূমিকম্পে এমন বালি তরল হয়ে যেতে পারে; প্রকৌশলীকে জিজ্ঞাসা করুন এটি নকশায় ধরা হয়েছে কি না।`,
            `There is loose sand under the water level (${holes.filter((h) => h.loose.length).map((h) => `${h.code}: ${h.loose.map((s) => n1(s.depth_m)).join(', ')} m`).join('; ')}). Such sand can turn to liquid in an earthquake; ask the engineer whether the design allows for it.`)}</li>}
          {holes.some((h) => h.firm === null) && <li className="font-semibold text-bad">{tr(
            `${holes.filter((h) => h.firm === null).map((h) => h.code).join(', ')} বোরহোলে শেষ পর্যন্ত শক্ত মাটি পাওয়া যায়নি। আরও গভীর বোরিং দরকার কি না প্রকৌশলীকে জিজ্ঞাসা করুন।`,
            `${holes.filter((h) => h.firm === null).map((h) => h.code).join(', ')} did not reach firm ground. Ask the engineer whether deeper borings are needed.`)}</li>}
        </ul>
      </Part>

      <Part n={3} title={tr('প্রতিটি বোরহোলের মাটির স্তর', 'Soil layers in each borehole')}>
        <div className="columns-2 gap-4">
          {holes.map((h) => (
            <div key={h.code} className="mb-2 break-inside-avoid">
              <h3 className="font-semibold">{h.code}</h3>
              {h.layers.length ? (
                <ul className="text-xs">
                  {h.layers.map((l, k) => <li key={k}>{n1(l.top)}–{n1(l.bottom)} {m}: {lang === 'en' ? l.soil_en || l.soil : l.soil}</li>)}
                </ul>
              ) : <p className="text-xs text-muted">{tr('স্তরের বিবরণ দেওয়া নেই।', 'No layers entered.')}</p>}
            </div>
          ))}
        </div>
      </Part>

      <Part n={4} title={tr('SPT মান কী বলে', 'What the SPT values say')}>
        <table className="table">
          <thead><tr><th className="num">{tr('গভীরতা', 'Depth')}</th>{holes.map((h) => <th key={h.code} className="num">{h.code}</th>)}</tr></thead>
          <tbody>
            {[...new Set(doc.boreholes.flatMap((h) => h.spt.map((s) => s.depth_m)))].sort((a, b) => a - b).map((d) => (
              <tr key={d}>
                <td className="num">{n1(d)} {m}</td>
                {doc.boreholes.map((h) => {
                  const s = h.spt.find((x) => x.depth_m === d);
                  return <td key={h.code} className={`num ${s && sptGrade(s.n_field, s.soil).weak ? 'font-semibold text-bad' : ''}`}>{s ? s.n_field : '—'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-muted">{tr(
          'লাল সংখ্যা দুর্বল মাটি। বালিতে: 4-এর কম খুব আলগা, 4–10 আলগা, 10–30 মাঝারি ঘন, 30–50 ঘন, 50-এর বেশি খুব ঘন। কাদা ও পলিতে: 2-এর কম খুব নরম, 2–4 নরম, 4–8 মাঝারি শক্ত, 8–15 শক্ত, 15–30 খুব শক্ত, 30-এর বেশি অত্যন্ত শক্ত।',
          'Red numbers are weak soil. Sand: under 4 very loose, 4–10 loose, 10–30 medium dense, 30–50 dense, over 50 very dense. Clay and silt: under 2 very soft, 2–4 soft, 4–8 medium stiff, 8–15 stiff, 15–30 very stiff, over 30 hard.',
        )}</p>
      </Part>

      <Part n={5} title={tr('ল্যাব পরীক্ষা', 'Lab tests')}>
        <p>{labs.length
          ? tr(`করা হয়েছে: ${labs.map((l) => LAB_TYPES[l].name[0]).join(', ')}।`, `Done: ${labs.map((l) => LAB_TYPES[l].name[1]).join(', ')}.`)
          : tr('কোনো ল্যাব পরীক্ষার ফল দেওয়া নেই।', 'No lab test results are entered.')}
          {' '}{(['ucs', 'consolidation', 'direct_shear', 'grain_size', 'atterberg'] as const).filter((l) => !labs.includes(l)).length > 0 && tr(
          `নেই: ${(['ucs', 'consolidation', 'direct_shear', 'grain_size', 'atterberg'] as const).filter((l) => !labs.includes(l)).map((l) => LAB_TYPES[l].name[0]).join(', ')}।`,
          `Not done: ${(['ucs', 'consolidation', 'direct_shear', 'grain_size', 'atterberg'] as const).filter((l) => !labs.includes(l)).map((l) => LAB_TYPES[l].name[1]).join(', ')}.`)}</p>
      </Part>

      <Part n={6} title={tr('পাইলের ক্ষমতা', 'Pile capacity')}>
        {doc.conclusions.length > 0 && <p className="mb-2">{tr('রিপোর্টের সিদ্ধান্ত', 'The report concludes')}: {doc.conclusions.map((c) =>
          `${pair(PILE_NAMES[c.pile_type])} ${formatNumber(c.diameter_m * 1000)} ${tr('মিমি', 'mm')} × ${n1(c.depth_m)} ${m}: ${n1(c.value * KN[c.unit])} ${kn}`).join('; ')}।</p>}
        {checked.length ? (
          <table className="table">
            <thead><tr>
              <th>{tr('পাইল', 'Pile')}</th><th>{tr('সবচেয়ে দুর্বল বোরহোল', 'Weakest borehole')}</th>
              <th className="num">{tr('রিপোর্টের মান', 'Report value')}</th><th className="num">{tr('নকশায় ধরা মান', 'Value for the design')}</th>
            </tr></thead>
            <tbody>
              {checked.map((s) => (
                <tr key={`${s.pile_type}${s.diameter_m}${s.depth_m}`}>
                  <td>{pair(PILE_NAMES[s.pile_type])} {formatNumber(s.diameter_m * 1000)} {tr('মিমি', 'mm')} × {n1(s.depth_m)} {m}</td>
                  <td>{s.capacity.lowest_borehole ?? '—'}</td>
                  <td className="num">{s.capacity.design_kn === undefined ? '—' : `${n1(s.capacity.design_kn)} ${kn}`}</td>
                  <td className="num font-semibold">{s.capacity.strict_kn === undefined ? '—' : `${n1(s.capacity.strict_kn)} ${kn}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-muted">{tr('পাইলের ক্ষমতার পুরো তথ্য নেই।', 'The pile capacity data is not complete.')}</p>}
        <p className="mt-1 text-xs text-muted">{tr(
          `নকশায় ধরা মান: সবচেয়ে দুর্বল বোরহোল, রিপোর্টের সবচেয়ে কড়া নিরাপত্তা গুণক, আর ${tests.some((t) => t.passed) ? 'পাস করা লোড টেস্ট থাকলে পুরো মান' : 'লোড টেস্ট না হওয়া পর্যন্ত অর্ধেক'}।`,
          `Value for the design: the weakest borehole, the report’s strictest safety factor, and ${tests.some((t) => t.passed) ? 'the full value where a passed load test covers the size' : 'half until a pile load test is done'}.`,
        )}</p>
      </Part>

      <Part n={7} title={tr('যাচাইয়ে যা পাওয়া গেছে ও প্রশ্ন', 'What the checks found, and questions')}>
        {findings.length ? (
          <ul className="list-disc space-y-0.5 ps-5">
            {findings.map((f) => <li key={f.id}><b>{f.level === 'serious' ? tr('গুরুতর', 'Serious') : tr('যাচাই করুন', 'Check')}:</b> {pair(f.text)}</li>)}
          </ul>
        ) : <p>{tr('সেভ করা তথ্যে কোনো গরমিল পাওয়া যায়নি। এতে রিপোর্ট নিরাপদ প্রমাণ হয় না।', 'No mismatch was found in the saved data. This does not prove the report is safe.')}</p>}
        {questions.length > 0 && (
          <ol className="mt-2 list-decimal space-y-0.5 ps-5">
            {questions.map((q) => <li key={q.id}>{both(q.question, q.question_en)}{q.answer ? ` — ${tr('উত্তর', 'Answer')}: ${both(q.answer, q.answer_en)}` : ` — ${tr('উত্তর বাকি', 'not answered')}`}</li>)}
          </ol>
        )}
      </Part>

      <Part n={8} title={tr('মাটির রিপোর্ট কীভাবে পড়বেন', 'How to read a soil report')}>
        <ReadingSteps />
      </Part>
    </article>
  );
}
