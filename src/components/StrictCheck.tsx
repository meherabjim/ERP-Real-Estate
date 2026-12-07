/** What stops an estimate from being relied on, grouped by who must deal with it. It never says that a design is safe. */
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown, Eye, EyeOff, HardHat, Layers, ShieldAlert, ShoppingCart, TriangleAlert, UserRound, type LucideIcon } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { bricksPerM3, calculateEstimate, type Inputs, type Result } from '../estimator/calc';
import { FIELD_BY_KEY, unitName } from '../estimator/fields';
import { HELP, WHO, type Help, type Who } from '../estimator/help';
import { checkInputs, parseInputs, type Limits } from '../estimator/inputs';
import { brickCheck, floorLoad, loadCapacity, ownWeight, pileCheck, SAND_RANGE, type Capacity, type Issue } from '../estimator/strict';
import { formatDate, formatNumber } from '../lib/format';
import { wholeMoney } from '../estimator/tables';
import { Badge, Card, Notice, TableScroll } from './ui';

const ICONS: Record<Who, LucideIcon> = { engineer: HardHat, soil: Layers, contractor: ShoppingCart, you: UserRound };

/** The values that can be entered straight from a warning. */
const QUICK: Record<string, (i: Inputs) => string> = {
  'no-load': () => 'buildingLoad', 'load-too-low': () => 'buildingLoad', 'sand-rate': () => 'rateSand',
  'no-openings': () => 'openingArea', 'beam-walls': () => 'wallUnderBeam', 'steel-default': () => 'steelPerM3',
  'pile-rate': (i) => (i.pileType === 'precast' ? 'ratePrecastPile' : 'rateBoredPile'),
};

export function StrictCheck({ issues, inputs, result, capacity, report, goTo, limits, onFix, onConfirm, chooseReport, onRates }: {
  issues: Issue[]; inputs: Inputs; result: Result; capacity: Capacity | null; report: string;
  goTo: (field: { key: string; section: string }) => void;
  limits: Limits;
  onFix: (key: string, value: number) => void;
  /** Says that the current value has been checked. */
  onConfirm: (key: string) => void;
  /** The list of reports for this site. */
  chooseReport: ReactNode;
  /** Opens the list of rates. Only admins can change them. */
  onRates?: () => void;
}) {
  const { tr, lang } = useApp();
  const navigate = useNavigate();
  const stops = issues.filter((x) => x.level === 'stop').length;
  const checks = issues.filter((x) => x.level === 'fix').length;
  // Values only the engineer can give. The estimate uses the safe side until then, so they are not counted as problems.
  const notes = issues.filter((x) => x.level === 'note');
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('erp:hide-checks') === '1'; } catch { return false; } });
  // The things to check stay folded until asked for, so the ones that block the work stand out.
  const [showChecks, setShowChecks] = useState(false);
  const toggle = () => setHidden((v) => { try { localStorage.setItem('erp:hide-checks', v ? '0' : '1'); } catch { /* no storage */ } return !v; });
  const kn = unitName('kN', lang);
  const m3 = unitName('m³', lang);
  const whole = (n: number) => formatNumber(Math.round(n));
  const piles = pileCheck(inputs, result, capacity);
  const { removed } = result.volumes;
  const brick = brickCheck(inputs);

  function open(help: Help) {
    if (help.target === 'report') { navigate(`/soil/${report}`); return; }
    if (help.target) {
      const el = document.getElementById(help.target === 'rates' ? 'part-rates' : help.target === 'info' ? 'needed-info' : help.target);
      if (el instanceof HTMLDetailsElement) el.open = true;
      el?.scrollIntoView({ block: 'start' });
      if (el instanceof HTMLSelectElement) el.focus({ preventScroll: true });
      return;
    }
    const key = help.field === 'pile-rate' ? (inputs.pileType === 'precast' ? 'ratePrecastPile' : 'rateBoredPile') : help.field!;
    goTo(FIELD_BY_KEY[key]);
  }

  function fix(id: string): ReactNode {
    if (id === 'no-report') return chooseReport;
    if (['undated', 'old-prices', 'own-rates'].includes(id)) {
      return onRates && <button type="button" className="btn btn-primary" onClick={onRates}>{tr('দর, উৎস ও তারিখ দিন', 'Enter rates, sources and dates')}</button>;
    }
    const key = QUICK[id]?.(inputs);
    if (!key) return null;
    return (
      <>
        <QuickFix key={key} name={key} inputs={inputs} limits={limits} onFix={(value) => onFix(key, value)} />
        {id === 'sand-rate' && inputs.rateSand <= SAND_RANGE.sylhet[1] && (
          <button type="button" className="btn mt-2" onClick={() => onConfirm(key)}><Check size={16} aria-hidden />{tr('দোকানের লিখিত দর দেখেছি, এই দরই ঠিক', 'I checked a written price. This rate is right')}</button>
        )}
      </>
    );
  }

  const card = (x: Issue) => {
    const help = HELP[x.id];
    const stop = x.level === 'stop';
    const Icon = ICONS[help.who];
    return (
      <li key={x.id} className={`mb-4 min-w-0 break-inside-avoid rounded-xl border border-t-4 border-line p-4 text-sm ${stop ? 'border-t-bad' : x.level === 'note' ? 'border-t-line' : 'border-t-gold'}`}>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs text-muted"><Icon size={15} className="shrink-0" aria-hidden />{WHO[help.who][lang]}</p>
        <p className="flex items-start gap-2 text-base font-semibold">
          {stop ? <ShieldAlert size={19} className="mt-0.5 shrink-0 text-bad" aria-label={tr('আগে সমাধান করুন', 'Must be solved')} />
          : x.level === 'note' ? <HardHat size={19} className="mt-0.5 shrink-0 text-muted" aria-label={tr('প্রকৌশলীর কাছ থেকে নিন', 'Get from the engineer')} />
          : <TriangleAlert size={19} className="mt-0.5 shrink-0 text-warn" aria-label={tr('যাচাই করুন', 'Check')} />}
          {help.title[lang]}
        </p>
        <p className="mt-1 text-muted">{help.action[lang]}</p>
        {fix(x.id) && <div className="mt-3">{fix(x.id)}</div>}
        <div className="mt-1 flex flex-wrap items-start gap-x-4">
          {/* This warning is about safety, so it is always shown in full. */}
          <details className="group min-w-0 flex-1 basis-40" open={x.id === 'too-few-piles'}>
            <summary className="flex min-h-9 list-none items-center gap-1 text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
              {tr('বিস্তারিত', 'Details')}<ChevronDown size={15} className="transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <p className="pb-1">{x.text[lang]}</p>
          </details>
          {!QUICK[x.id] && x.id !== 'no-report' && !(onRates && help.target === 'rates') && (help.field || (help.target && (help.target !== 'report' || report))) && (
            <button type="button" className="inline-flex min-h-9 items-center gap-1 font-medium text-accent hover:underline" onClick={() => open(help)}>
              {help.target === 'report' ? tr('রিপোর্ট খুলুন', 'Open the report') : tr('এখানে যান', 'Go there')}<ArrowRight size={15} aria-hidden />
            </button>
          )}
        </div>
      </li>
    );
  };

  const facts: [string, string][] = [
    [tr('কংক্রিট ও দেয়ালের ওজন (পাইল ছাড়া)', 'Weight of concrete and walls, without piles'), `${whole(ownWeight(result))} ${kn}`],
    [tr('মানুষ, আসবাব ও ফিনিশিং (অনুমান)', 'People, furniture and finishes (assumed)'), `${whole(floorLoad(inputs, result))} ${kn}`],
    [tr('প্রকৌশলীর দেওয়া মোট লোড', 'Total load from the engineer'), inputs.buildingLoad === null ? tr('দেওয়া হয়নি', 'Not entered') : `${whole(inputs.buildingLoad)} ${kn}`],
    [tr('যাচাইয়ে ধরা লোড', 'Load used for this check'), `${whole(piles.load)} ${kn}`],
    [tr('প্রতি পাইলের কড়া মান', 'Strict value per pile'), capacity?.complete ? `${formatNumber(capacity.strict_kn!)} ${kn}` : '—'],
    [tr('1 ঘনমিটার দেয়ালে', 'In 1 m³ of wall'), tr(
      `${whole(bricksPerM3(inputs))}টি ইট, ইট ও মসলা মিলে ${brick.filled.toFixed(2)} ${m3}`, `${whole(bricksPerM3(inputs))} bricks; bricks and mortar fill ${brick.filled.toFixed(2)} ${m3}`)],
  ];
  return (
    <Card
      className="no-print" title={tr('ভবন তৈরির আগে যা ঠিক করতে হবে', 'What to fix before building')}
      action={(
        <>
          <Badge tone={stops ? 'bad' : 'warn'}>{tr('প্রাথমিক হিসাব', 'Preliminary')}</Badge>
          {issues.length > 0 && (
            <button type="button" className="btn" aria-expanded={!hidden} onClick={toggle}>
              {hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}{hidden ? tr('দেখান', 'Show') : tr('লুকান', 'Hide')}
            </button>
          )}
        </>
      )}
    >
      {hidden && issues.length > 0 ? (
        <p className="text-sm text-muted">{tr(`${stops}টি আগে সমাধান করতে হবে, ${checks}টি যাচাই বাকি। দেখতে "দেখান" চাপুন। প্রিন্টে সবগুলো থাকে।`, `${stops} must be solved first and ${checks} still need checking. Press "Show" to see them. They are always in the printout.`)}</p>
      ) : (
      <>
      {stops + checks > 0 ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3">
            <Count icon={ShieldAlert} tone="bad" n={stops} text={tr('আগে সমাধান করতে হবে', 'must be solved first')} />
            <Count icon={TriangleAlert} tone="warn" n={checks} text={tr('যাচাই করতে হবে', 'to check')} />
          </div>
          <p className="mb-4 text-sm text-muted">{tr('নিচে আসল মান দিন। ঠিক মান দিলে সেই সতর্কতা নিজে থেকেই চলে যাবে। অ্যাপ কোনো মান আন্দাজ করে না।', 'Enter the real values below. Each warning goes away once its value is right. The app never guesses a value.')}</p>
        </>
      ) : <Notice>{tr('এই যাচাইয়ে কোনো সমস্যা পাওয়া যায়নি। এতে নকশা নিরাপদ প্রমাণ হয় না, প্রকৌশলীর অনুমোদন লাগবেই।', 'These checks found no problems. This does not prove that the design is safe. The engineer’s approval is still needed.')}</Notice>}
      {/* Columns, not a grid, so a short card leaves no empty space beside a long one. */}
      <ul className="gap-4 md:columns-2 xl:columns-3">
        {issues.filter((x) => x.level === 'stop' || (showChecks && x.level === 'fix')).map(card)}
      </ul>
      {checks + notes.length > 0 && (
        <button type="button" className="btn mt-4" aria-expanded={showChecks} onClick={() => setShowChecks((v) => !v)}>
          <ChevronDown size={16} className={showChecks ? 'rotate-180' : ''} aria-hidden />
          {showChecks ? tr('যাচাইয়ের বিষয়গুলো লুকান', 'Hide the things to check') : checks ? tr(`যাচাই করার ${checks}টি বিষয় দেখুন`, `Show ${checks} things to check`) : tr(`প্রকৌশলীর কাছ থেকে নেওয়ার ${notes.length}টি তথ্য দেখুন`, `Show ${notes.length} values to get from the engineer`)}
        </button>
      )}
      {showChecks && notes.length > 0 && (
        <section className="mt-5">
          <h3 className="font-semibold">{tr(`প্রকৌশলীর কাছ থেকে নেবেন: ${notes.length}টি`, `To get from the engineer: ${notes.length}`)}</h3>
          <p className="mb-3 text-sm text-muted">{tr('এগুলো সমস্যা নয়। প্রকৌশলীর মান না আসা পর্যন্ত হিসাবে নিরাপদ দিকের মান ধরা আছে।', 'These are not problems. Until the engineer gives them, the estimate uses values on the safe side.')}</p>
          <ul className="gap-4 md:columns-2 xl:columns-3">{notes.map(card)}</ul>
        </section>
      )}

      </>
      )}
      <details open={!hidden}>
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-accent">{tr('যাচাইয়ের হিসাব', 'How this was checked')}</summary>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([name, value]) => <div key={name} className="min-w-0"><dt className="text-muted">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        <p className="mt-3 text-xs text-muted">{tr(
          `ওজনের হিসাবে কংক্রিট প্রতি ঘনমিটারে 24 ও দেয়াল 18 কিলোনিউটন (অনুমান)। মানুষ ও আসবাব ${inputs.liveLoad} এবং ফিনিশিং ${inputs.finishLoad} কিলোনিউটন/বর্গমিটার (অনুমান)। পানির ট্যাংক, সিঁড়ি, লিফট, বাতাস ও ভূমিকম্পের লোড নেই, তাই আসল লোড আরও বেশি হবে।`,
          `The weight uses 24 kN/m³ for concrete and 18 kN/m³ for walls (assumed), plus ${inputs.liveLoad} kN/m² for people and furniture and ${inputs.finishLoad} kN/m² for finishes (assumed). Water tanks, stairs, lifts, wind and earthquakes are not included, so the real load is higher.`,
        )}</p>
        <p className="mt-2 text-xs text-muted">{tr(
          `একই কংক্রিট দুইবার ধরা হয়নি: বিমের ${formatNumber(removed.beam)} ও কলামের ${formatNumber(removed.column)} ঘনমিটার স্ল্যাবের ভেতরে পড়ে, তাই শুধু স্ল্যাবে ধরা হয়েছে। স্ল্যাব, বিম ও ফাঁকা জায়গার জন্য দেয়াল থেকে ${formatNumber(removed.wall)} ঘনমিটার বাদ গেছে।`,
          `No concrete is counted twice: ${formatNumber(removed.beam)} m³ of the beams and ${formatNumber(removed.column)} m³ of the columns are inside the slab, so they are counted only as slab. ${formatNumber(removed.wall)} m³ was taken off the walls for slabs, beams and openings.`,
        )}</p>
      </details>
    </Card>
  );
}

/** Enters one value without leaving the warning. The warning stays until the button is pressed, so it cannot disappear while typing. */
function QuickFix({ name: key, inputs, limits, onFix }: { name: string; inputs: Inputs; limits: Limits; onFix: (value: number) => void }) {
  const { tr, lang } = useApp();
  const field = FIELD_BY_KEY[key];
  const [text, setText] = useState(inputs[key] === null || inputs[key] === undefined ? '' : String(inputs[key]));
  const [error, setError] = useState('');
  const id = `fix-${key}`;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const next = parseInputs({ ...inputs, [key]: text });
        const problem = next[key] === null ? { bn: 'এই মানটি দিন।', en: 'This value is needed.' } : checkInputs(next, limits)[key];
        setError(problem ? problem[lang] : '');
        if (!problem) onFix(next[key]);
      }}
    >
      <label htmlFor={id} className="mb-1 block text-xs text-muted">{field.label[lang]} ({unitName(field.unit, lang)})</label>
      <span className="flex gap-2">
        <input
          id={id} className="input max-w-52" inputMode="decimal" autoComplete="off" value={text} aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined} onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">{tr('বসান', 'Enter')}</button>
      </span>
      {error && <p id={`${id}-error`} className="mt-1 text-bad">{error}</p>}
    </form>
  );
}

function Count({ icon: Icon, tone, n, text }: { icon: LucideIcon; tone: 'bad' | 'warn'; n: number; text: string }) {
  return (
    <p className={`flex min-w-0 items-center gap-3 rounded-xl p-3 ${tone === 'bad' ? 'bg-bad-soft' : 'bg-warn-soft'}`}>
      <Icon size={22} className={`shrink-0 ${tone === 'bad' ? 'text-bad' : 'text-warn'}`} aria-hidden />
      <span className="min-w-0 text-sm"><b className="text-xl font-bold">{n}</b> {text}</span>
    </p>
  );
}

export interface ReportSummary {
  boreholes: { code: string; total_depth_m: number; groundwater_m: number | null }[];
  groundwater: number | null;
  /** A level the engineer chose instead, with the reason. */
  design: { value: number; reason: string } | null;
}

/** Facts from the selected soil report. Without a report, nothing is shown as if it were real. */
export function SoilFacts({ summary, length }: { summary: ReportSummary | null; length: number }) {
  const { tr } = useApp();
  if (!summary) return <Notice tone="warn">{tr('মাটির রিপোর্ট বেছে নেওয়া হয়নি। বোরহোল ও পানির স্তরের তথ্য রিপোর্ট থেকেই আসে।', 'No soil report selected. Borehole and groundwater details come only from the report.')}</Notice>;
  const levels = summary.boreholes.map((b) => b.groundwater_m).filter((x): x is number => x !== null);
  // The highest water is the smallest depth below the ground.
  const highest = levels.length ? Math.min(...levels) : null;
  const differs = highest !== null && summary.groundwater !== null && Math.abs(summary.groundwater - highest) > 0.1;
  return (
    <div className="space-y-3">
      <TableScroll>
        <table className="table">
          <caption className="mb-2 text-start text-sm font-semibold">{tr(`মাটির রিপোর্টের ${summary.boreholes.length}টি বোরহোল`, `${summary.boreholes.length} boreholes in the soil report`)}</caption>
          <thead><tr><th>{tr('বোরহোল', 'Borehole')}</th><th className="num">{tr('গভীরতা', 'Depth')}</th><th className="num">{tr('মাটির নিচে পানি', 'Water below ground')}</th></tr></thead>
          <tbody>
            {summary.boreholes.map((b) => (
              <tr key={b.code}>
                <td>{b.code}</td>
                <td className={`num ${b.total_depth_m <= length ? 'font-semibold text-bad' : ''}`}>{formatNumber(b.total_depth_m)} {tr('মিটার', 'm')}</td>
                <td className="num">{b.groundwater_m === null ? tr('নেই', 'Missing') : `${formatNumber(b.groundwater_m)} ${tr('মিটার', 'm')}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {summary.design && <Notice>{tr(`প্রকৌশলীর নেওয়া পানির স্তর: মাটির ${formatNumber(summary.design.value)} মিটার নিচে। কারণ: ${summary.design.reason}`, `The engineer’s groundwater level: ${formatNumber(summary.design.value)} m below ground. Reason: ${summary.design.reason}`)}</Notice>}
      {highest !== null && !summary.design && <p className="text-sm">{tr(`নকশার জন্য সবচেয়ে ওপরের পানির স্তর: মাটির ${formatNumber(highest)} মিটার নিচে। প্রকৌশলী অন্য মান নিলে কারণ লিখিত দেবেন।`, `Highest groundwater, used for the design: ${formatNumber(highest)} m below ground. If the engineer uses another value, get the reason in writing.`)}</p>}
      {differs && <Notice tone="warn">{tr(`রিপোর্টের মূল অংশে পানির স্তর ${formatNumber(summary.groundwater!)} মিটার, কিন্তু বোরহোলে ${formatNumber(Math.min(...levels))} থেকে ${formatNumber(Math.max(...levels))} মিটার। প্রকৌশলীকে জিজ্ঞেস করুন।`, `The main report says ${formatNumber(summary.groundwater!)} m, but the boreholes show ${formatNumber(Math.min(...levels))} to ${formatNumber(Math.max(...levels))} m. Ask the engineer.`)}</Notice>}
      <p className="text-xs text-muted">{tr('রিপোর্টটি শুধু বোরিং করা জায়গাগুলোর মাটি দেখায়, মাঝের মাটি আলাদা হতে পারে।', 'The report covers only the places that were bored. The soil between them can be different.')}</p>
    </div>
  );
}

/** Bored pile sizes from the owner's brief: 18, 20 and 24 inches wide, and 60 and 65 feet long. */
export const PILE_SIZES = [['18″', 0.457], ['20″', 0.508], ['24″', 0.61]] as const;
export const PILE_LENGTHS = [['60′', 18.3], ['65′', 19.8]] as const;

/** Compares pile sizes using the same strict rules. It compares the report's values, and is not a pile design. */
export function PileOptions({ report, inputs, result, onChoose }: {
  report: string; inputs: Inputs; result: Result; onChoose: (patch: Inputs) => void;
}) {
  const { tr, lang } = useApp();
  const sizes = PILE_LENGTHS.flatMap(([ft, pileLength]) => PILE_SIZES.map(([inch, pileDia]) => ({ name: `${inch} × ${ft}`, pileDia, pileLength })));
  const data = useData(report ? `pile-options-${report}` : null, (b) => Promise.all(sizes.map(async (s) => ({
    ...s, capacity: await loadCapacity(b, report, { ...inputs, pileType: 'bored', pileDia: s.pileDia, pileLength: s.pileLength }),
  }))));
  const kn = unitName('kN', lang);
  // For each size that the report covers: how many piles are needed, and what they cost with this estimate's rates.
  const options = sizes.map((s) => {
    const c = data.data?.find((x) => x.name === s.name)?.capacity;
    const check = c?.complete ? pileCheck({ ...inputs, pileDia: s.pileDia, pileLength: s.pileLength }, result, c) : null;
    const count = check?.atLeast ?? null;
    const cost = count ? calculateEstimate({ ...inputs, pileType: 'bored', pileShape: 'round', pileDia: s.pileDia, pileLength: s.pileLength, pileCount: count }).cost : null;
    return { ...s, c, check, count, piles: cost?.piles ?? null, rateMissing: cost?.pileRateMissing ?? false };
  });
  const priced = options.filter((o) => o.piles !== null);
  const best = priced.length ? priced.reduce((a, b) => (b.piles! < a.piles! ? b : a)) : null;
  return (
    <div className="mt-5 space-y-3">
      {best && (
        <Notice tone="good">
          {tr(`সবচেয়ে কম খরচে: ${best.name} মাপের ${best.count}টি বোরড পাইল, খরচ প্রায় ${wholeMoney(best.piles!)}${best.rateMissing ? ' (পাইলিং কাজের দর ছাড়া)' : ''}। ওপরের "বেছে নিন" চাপলে এস্টিমেটে বসবে।`,
            `Lowest cost: ${best.count} bored piles of ${best.name}, about ${wholeMoney(best.piles!)}${best.rateMissing ? ' (without the piling work rate)' : ''}. Press "Choose" to use it in the estimate.`)}
        </Notice>
      )}
      <h3 className="text-sm font-semibold">{tr('বোরড পাইলের মাপ বেছে নিন', 'Choose a bored pile size')}</h3>
      <TableScroll>
        <table className="table min-w-[36rem]">
          <thead><tr>
            <th>{tr('মাপ (ব্যাস × দৈর্ঘ্য)', 'Size (width × length)')}</th><th>{tr('সবচেয়ে কম', 'Lowest')}</th>
            <th className="num">{tr('কড়া মান', 'Strict value')}</th><th className="num">{tr('লোড ÷ কড়া মান', 'Load ÷ strict value')}</th><th className="num">{tr('পাইলের খরচ', 'Piling cost')}</th><th><span className="sr-only">{tr('বাছাই', 'Choose')}</span></th>
          </tr></thead>
          <tbody>
            {options.map((s) => {
              const { c, check } = s;
              const chosen = inputs.pileType === 'bored' && inputs.pileDia === s.pileDia && inputs.pileLength === s.pileLength;
              return (
                <tr key={s.name} className={chosen ? 'bg-accent-soft' : ''}>
                  <td className="whitespace-nowrap"><b className="font-semibold">{s.name}</b><span className="block text-xs text-muted">{s.pileDia} × {s.pileLength} {tr('মিটার', 'm')}</span></td>
                  <td>{c?.complete ? <>{c.lowest_borehole}<span className="block text-xs text-muted">{formatNumber(c.design_kn!)} {kn}</span></> : '—'}</td>
                  <td className="num">{c?.complete ? <>{formatNumber(c.strict_kn!)} {kn}<span className="block text-xs text-muted">{c.from_spt ? tr('SPT থেকে, ', 'from SPT, ') : ''}FS {c.fs_stated}{!c.load_tested && ' · 50%'}</span></> : report ? tr('রিপোর্টে নেই', 'Not in the report') : tr('রিপোর্ট নেই', 'No report')}</td>
                  <td className="num font-semibold">{check?.atLeast ? tr(`কমপক্ষে ${check.atLeast}টি`, `at least ${check.atLeast}`) : '—'}</td>
                  <td className="num">{s.piles !== null ? <>{wholeMoney(s.piles)}{best?.name === s.name && <> <Badge tone="good">{tr("সেরা", "Best")}</Badge></>}</> : "—"}</td>
                  <td>{chosen ? <Badge tone="accent">{tr('বাছাই করা', 'Chosen')}</Badge>
                    : <button type="button" className="btn" aria-label={tr(`${s.name} বেছে নিন`, `Choose ${s.name}`)} onClick={() => onChoose({ pileType: 'bored', pileShape: 'round', pileDia: s.pileDia, pileLength: s.pileLength })}>{tr('বেছে নিন', 'Choose')}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      <p className="text-xs text-muted">{tr(
        'এটি পাইলের নকশা নয়। এখানে শুধু রিপোর্টের সবচেয়ে কম মান, কড়া নিরাপত্তা গুণক ও লোড টেস্টের নিয়ম ধরে ভাগ করা হয়েছে। আসল নকশায় আরও বেশি পাইল লাগতে পারে। অন্য মাপ ওপরের ঘরে লিখতে পারেন।',
        'This is not a pile design. It only divides the load by the report’s lowest value after the stricter safety factor and load test rule. The real design may need more piles. The piling cost is the concrete, steel and labour of the piles, and the piling work when its rate is set. You can enter another size in the boxes above.',
      )}</p>
    </div>
  );
}

export interface RateRow {
  key: string; name: string; unit: string; status: string; source: string; date: string | null;
  /** This estimate does not use the configured value. */
  own: boolean;
}

/** The value, source and date of every material rate. */
export function RateSources({ inputs, rates, onRates }: { inputs: Inputs; rates: RateRow[]; onRates?: () => void }) {
  const { tr } = useApp();
  return (
    <details className="group card">
      <summary className="flex min-h-10 list-none flex-wrap items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
        {tr('দরের উৎস ও তারিখ', 'Where the rates come from')}
        <span className="text-sm font-normal text-muted">{tr('শুধু অ্যাডমিন দেখেন', 'Only the admin sees this')}</span>
        <ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {onRates && <div className="mt-3 flex justify-end"><button type="button" className="btn" onClick={onRates}>{tr('হালনাগাদ', 'Update')}</button></div>}
      <div className="mt-3">
      <TableScroll>
        <table className="table min-w-[30rem]">
          <thead><tr><th>{tr('দর', 'Rate')}</th><th className="num">{tr('মান', 'Value')}</th><th>{tr('উৎস', 'Source')}</th><th>{tr('তারিখ', 'Date')}</th></tr></thead>
          <tbody>
            {rates.map((r) => {
              const { own } = r;
              return (
                <tr key={r.key}>
                  <td className="font-medium">{r.name}</td>
                  <td className="num">{inputs[r.key] === null ? '—' : formatNumber(inputs[r.key])}<span className="block text-xs text-muted">{r.unit}</span></td>
                  <td>{own ? tr('এই এস্টিমেটে নিজে দেওয়া', 'Entered in this estimate') : r.source || '—'}
                    {(own || r.status !== 'confirmed') && <span className="mt-1 block"><Badge tone="warn">{tr('যাচাই বাকি', 'Not verified')}</Badge></span>}</td>
                  <td>{!own && r.date ? formatDate(r.date) : <Badge tone="bad">{tr('তারিখ নেই', 'No date')}</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      </div>
    </details>
  );
}
