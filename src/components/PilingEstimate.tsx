import { ArrowDownToLine } from 'lucide-react';
/**
 * The piling estimate on its own, as an engineer writes it: the bar list of one pile (how many bars, how thick, how
 * long, and how far apart the spiral and rings go), the pile caps under each kind of column, the column bars, and the
 * cost of the piles and caps. The same numbers are inside the whole estimate. Shown on the estimate page and printed.
 */
import type { ReactNode } from 'react';
import { useApp } from '../context/App';
import type { Inputs, Result } from '../estimator/calc';
import { CAPS_CROWDED, DETAIL, foundationCost, type BarLine } from '../estimator/piling';
import { wholeMoney } from '../estimator/tables';
import { formatNumber } from '../lib/format';
import { Card } from './ui';

type Tr = (bn: string, en: string) => string;

const ROLE: Record<string, [string, string]> = {
  main: ['মূল রড', 'Main bars'], spiral: ['স্পাইরাল রিং', 'Spiral'], rings: ['শক্ত রাখার রিং', 'Stiffener rings'],
  ties: ['রিং (টাই)', 'Ties'], bottom: ['নিচের জাল', 'Bottom mesh'], top: ['ওপরের জাল', 'Top mesh'], starter: ['ক্যাপে বসানো রড', 'Starter bars in the cap'],
};
const KIND: Record<string, [string, string]> = {
  corner: ['কোণের কলাম', 'Corner columns'], edge: ['পাশের কলাম', 'Edge columns'], inner: ['ভেতরের কলাম', 'Inner columns'], any: ['কলাম', 'Columns'], raft: ['পুরো ভবনের নিচে (র‍্যাফট)', 'Under the whole building (raft)'],
};

const n = (x: number, d = 2) => formatNumber(Number(x.toFixed(d)));
const mmText = (x: number) => formatNumber(Math.round(x * 1000));

function Bars({ bars, tr, times = 1 }: { bars: BarLine[]; tr: Tr; times?: number }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>{tr('রড', 'Bar')}</th><th className="num">{tr('মাপ', 'Size')}</th><th className="num">{tr('সংখ্যা', 'Number')}</th>
          <th className="num">{tr('প্রতিটি', 'Each')}</th><th className="num">{tr('মোট দৈর্ঘ্য', 'Total length')}</th><th className="num">{tr('ওজন (অপচয় ছাড়া)', 'Weight (before waste)')}</th>
        </tr>
      </thead>
      <tbody>
        {bars.map((b) => (
          <tr key={b.role + b.mm + b.length}>
            <td>{tr(...ROLE[b.role])}{b.at ? tr(`, ${mmText(b.at)} মিমি পরপর`, `, ${mmText(b.at)} mm apart`) : ''}</td>
            <td className="num">{tr(`${b.mm} মিমি`, `${b.mm} mm`)}</td>
            <td className="num">{formatNumber(b.count * times)}</td>
            <td className="num">{tr(`${n(b.length)} মি`, `${n(b.length)} m`)}</td>
            <td className="num">{tr(`${n(b.count * b.length * times, 1)} মি`, `${n(b.count * b.length * times, 1)} m`)}</td>
            <td className="num">{tr(`${n(b.kg * times, 1)} কেজি`, `${n(b.kg * times, 1)} kg`)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><td colSpan={5}>{tr('মোট রড', 'Total steel')}</td><td className="num">{tr(`${n(bars.reduce((a, b) => a + b.kg, 0) * times, 1)} কেজি`, `${n(bars.reduce((a, b) => a + b.kg, 0) * times, 1)} kg`)}</td></tr>
      </tfoot>
    </table>
  );
}

function Part({ title, children, print }: { title: string; children: ReactNode; print: boolean }) {
  return (
    <div className={print ? 'mt-3 break-inside-avoid' : 'mt-5'}>
      <h3 className={print ? 'mb-1 font-semibold text-night' : 'mb-2 font-semibold'}>{title}</h3>
      {children}
    </div>
  );
}

/** The share of the ground under the building that the pile caps cover. */
const capShare = (groups: { a: number; b: number; caps: number }[], footprintM2: number) =>
  footprintM2 > 0 ? groups.reduce((sum, g) => sum + g.a * g.b * g.caps, 0) / footprintM2 : 0;

/**
 * `sptBoth`: with a pile value from SPT readings (a report without a table, or the assumed soil), the value of one pile
 * by the usual method and by BNBC 2020; the lower is used (assumedSoil.ts sptBoth, app.spt_capacity_kn).
 */
export function PilingTables({ inputs: i, result: r, print = false, sptBoth = null }: { inputs: Inputs; result: Result; print?: boolean; sptBoth?: { usual: number; bnbc: number } | null }) {
  const { tr, lang } = useApp();
  const f = r.quantities.foundation;
  const p = f.pile;
  if (!p) return null;
  const c = foundationCost(i, r);
  const carting = r.cost.works.rows.some((x) => x.id === 'carting');
  const noLoadTest = !c.pile.extra.some((x) => x.id === 'loadTest');
  const bored = p.type === 'bored';
  const note = print ? 'mt-1 text-xs text-muted' : 'mt-2 text-sm text-muted';
  const money = (x: number) => wholeMoney(x);
  const m3 = (x: number) => tr(`${n(x)} ঘনমিটার`, `${n(x)} m³`);
  const bags = (x: number) => tr(`${formatNumber(Math.ceil(x - 1e-9))} ব্যাগ`, `${formatNumber(Math.ceil(x - 1e-9))} bags`);
  const kg = (x: number) => tr(`${formatNumber(Math.round(x))} কেজি`, `${formatNumber(Math.round(x))} kg`);
  const main = p.bars[0];
  return (
    <>
      <p className={print ? '' : 'text-sm'}>{tr(
        `${formatNumber(p.count)}টি ${bored ? 'বোরড' : 'প্রিকাস্ট'} পাইল, ${mmText(p.width)} মিমি ${p.shape === 'square' ? 'চারকোনা' : 'ব্যাস'}, প্রতিটি ${n(p.length, 1)} মিটার লম্বা।`,
        `${formatNumber(p.count)} ${bored ? 'bored' : 'precast'} piles, ${mmText(p.width)} mm ${p.shape === 'square' ? 'square' : 'diameter'}, each ${n(p.length, 1)} m long.`,
      )}</p>
      {sptBoth && <p className={note}>{tr(
        `মাটির এসপিটি থেকে একটি পাইলের মান: সাধারণ পদ্ধতিতে ${n(sptBoth.usual, 0)} কিলোনিউটন, জাতীয় বিল্ডিং কোড ২০২০-এর কাদা ও পলির মানে ${n(sptBoth.bnbc, 0)} কিলোনিউটন। কমটি, ${n(Math.min(sptBoth.usual, sptBoth.bnbc), 0)} কিলোনিউটন, নেওয়া হয়েছে; নিরাপত্তা গুণক ৩ (লোড টেস্ট পাস করলে ২)।`,
        `One pile's value from the SPT readings: ${n(sptBoth.usual, 0)} kN by the usual method, ${n(sptBoth.bnbc, 0)} kN with BNBC 2020's clay and silt values. The lower, ${n(Math.min(sptBoth.usual, sptBoth.bnbc), 0)} kN, is used; safety factor 3 (2 with a passed load test).`,
      )}</p>}

      <Part title={tr('একটি পাইলের রড', 'Bars in one pile')} print={print}>
        <Bars bars={p.bars} tr={tr} />
        <ul className={`${note} list-disc space-y-0.5 ps-5`}>
          <li>{tr(
            `মূল রড ${main.count}টি ${main.mm} মিমি, পাইলের পুরো দৈর্ঘ্যে। ক্যাপের ভেতরে ${mmText((DETAIL.anchor * main.mm) / 1000)} মিমি ঢুকবে। 12 মিটারের রড জোড়া দিতে ${mmText((DETAIL.lap * main.mm) / 1000)} মিমি ওভারল্যাপ।`,
            `${main.count} main bars of ${main.mm} mm over the full length, going ${mmText((DETAIL.anchor * main.mm) / 1000)} mm into the cap. Where 12 m bars are joined, they overlap ${mmText((DETAIL.lap * main.mm) / 1000)} mm.`,
          )}</li>
          <li>{p.ties.kind === 'spiral'
            ? tr(`${p.ties.mm} মিমি স্পাইরাল: ওপরের ${n(p.ties.closeLength, 1)} মিটারে ${mmText(p.ties.closeAt)} মিমি পরপর, বাকি অংশে ${mmText(p.ties.at)} মিমি পরপর।`,
              `${p.ties.mm} mm spiral: ${mmText(p.ties.closeAt)} mm apart in the top ${n(p.ties.closeLength, 1)} m, and ${mmText(p.ties.at)} mm apart below.`)
            : tr(`${p.ties.mm} মিমি রিং: দুই মাথার ${n(p.ties.closeLength, 1)} মিটারে ${mmText(p.ties.closeAt)} মিমি পরপর, মাঝে ${mmText(p.ties.at)} মিমি পরপর।`,
              `${p.ties.mm} mm ties: ${mmText(p.ties.closeAt)} mm apart for ${n(p.ties.closeLength, 1)} m at each end, and ${mmText(p.ties.at)} mm apart between.`)}</li>
          {bored && <li>{tr(`খাঁচা শক্ত রাখতে ${DETAIL.bored.ring} মিমি রিং, প্রতি ${DETAIL.bored.ringEvery} মিটারে একটি।`, `A ${DETAIL.bored.ring} mm stiffener ring every ${DETAIL.bored.ringEvery} m keeps the cage in shape.`)}</li>}
          <li>{tr(`রডের ওপর কংক্রিটের ঢাকনা (ক্লিয়ার কভার) ${mmText(p.cover)} মিমি।`, `Clear cover to the bars: ${mmText(p.cover)} mm.`)}</li>
          {bored && <li>{tr(
            `ঢালাই: পাইলের মাপে ${m3(p.netM3)}, মাথায় ${mmText(DETAIL.bored.head)} মিমি বাড়তি (পরে ভেঙে ফেলা হয়, ${m3(p.headM3)}) আর গর্তের জন্য ${DETAIL.bored.extra * 100}% বাড়তি মিলে ${m3(p.pouredM3)}।`,
            `Concrete: ${m3(p.netM3)} in the finished piles; with ${mmText(DETAIL.bored.head)} mm extra at the head (broken off later, ${m3(p.headM3)}) and ${DETAIL.bored.extra * 100}% extra for the bored hole, ${m3(p.pouredM3)} is poured.`,
          )}</li>}
        </ul>
      </Part>

      {f.caps && (
        <Part title={f.caps.raft ? tr('পাইল র‍্যাফট', 'Pile raft') : tr('পাইল ক্যাপ', 'Pile caps')} print={print}>
          <table className="table">
            <thead>
              <tr>
                <th>{tr('কোথায়', 'Where')}</th><th className="num">{tr('ক্যাপ', 'Caps')}</th><th className="num">{tr('প্রতি ক্যাপে পাইল', 'Piles a cap')}</th>
                <th className="num">{tr('মাপ (মিটার)', 'Size (m)')}</th><th className="num">{tr('কংক্রিট', 'Concrete')}</th><th className="num">{tr('রড (অপচয় ছাড়া)', 'Steel (before waste)')}</th>
              </tr>
            </thead>
            <tbody>
              {f.caps.groups.map((g, k) => (
                <tr key={k}>
                  <td>{tr(...KIND[g.kind ?? 'any'])}</td><td className="num">{formatNumber(g.caps)}</td><td className="num">{formatNumber(g.piles)}</td>
                  <td className="num">{n(g.a)} × {n(g.b)} × {n(g.h)}</td>
                  <td className="num">{m3(g.m3 * g.caps)}</td><td className="num">{kg(g.steelKg * g.caps)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>{tr('মোট', 'Total')}</td><td className="num">{formatNumber(f.caps.caps)}</td><td className="num">{formatNumber(p.count)}</td><td /><td className="num">{m3(f.caps.m3)}</td><td className="num">{kg(f.caps.steelKg)}</td></tr>
            </tfoot>
          </table>
          <ul className={`${note} list-disc space-y-0.5 ps-5`}>
            <li>{tr(
              `পাইল থেকে পাইল ${mmText(DETAIL.cap.spacing * p.width)} মিমি (${DETAIL.cap.spacing} গুণ ব্যাস), শেষ পাইলের বাইরে ${mmText(DETAIL.cap.edge)} মিমি।`,
              `Piles ${mmText(DETAIL.cap.spacing * p.width)} mm apart (${DETAIL.cap.spacing} widths), with the cap ${mmText(DETAIL.cap.edge)} mm past the outer piles.`,
            )}</li>
            <li>{tr(
              `নিচে ${DETAIL.cap.bottom} মিমি রড ${mmText(DETAIL.cap.bottomAt)} মিমি পরপর দুই দিকে, দুই পাশে ওপরে বাঁকানো; ওপরে ${DETAIL.cap.top} মিমি রড ${mmText(DETAIL.cap.topAt)} মিমি পরপর দুই দিকে। কভার ${mmText(DETAIL.cap.cover)} মিমি।`,
              `${DETAIL.cap.bottom} mm bars ${mmText(DETAIL.cap.bottomAt)} mm apart both ways at the bottom, bent up the sides, and ${DETAIL.cap.top} mm bars ${mmText(DETAIL.cap.topAt)} mm apart both ways at the top. Cover ${mmText(DETAIL.cap.cover)} mm.`,
            )}</li>
            <li>{tr(`ক্যাপের নিচে ${mmText(DETAIL.cap.lean)} মিমি লিন কংক্রিট: ${m3(f.caps.leanM3)}।`, `${mmText(DETAIL.cap.lean)} mm of lean concrete under the caps: ${m3(f.caps.leanM3)}.`)}</li>
            {f.caps.raft && <li>{tr(
              `প্রতিটি কলামের নিচে আলাদা ক্যাপ দিলে ক্যাপগুলো প্রায় গায়ে গায়ে লেগে যেত, তাই পুরো ভবনের নিচে একটাই পাইল র‍্যাফট ধরা হয়েছে। মাপ প্রকৌশলীর সাথে মিলিয়ে নিন।`,
              `Separate caps under each column would almost touch, so one pile raft under the whole building is used. Check its size with the engineer.`,
            )}</li>}
            {!f.caps.raft && capShare(f.caps.groups, r.volumes.footprint) > CAPS_CROWDED && <li className="font-semibold text-bad">{tr(
              `ক্যাপগুলো ভবনের নিচের জায়গার প্রায় ${Math.round(capShare(f.caps.groups, r.volumes.footprint) * 100)}% জুড়ে, পাশের ক্যাপের মাঝে প্রায় ফাঁক নেই। এমন হলে আলাদা ক্যাপের বদলে পাইল র‍্যাফট, অথবা বড় বা লম্বা পাইল নিয়ে প্রকৌশলীর সাথে কথা বলুন।`,
              `The caps cover about ${Math.round(capShare(f.caps.groups, r.volumes.footprint) * 100)}% of the ground under the building, with hardly any gap between them. Ask the engineer about a pile raft instead of separate caps, or larger or longer piles.`,
            )}</li>}
            {Math.abs(f.caps.m3 - i.capConcrete) > 0.05 && <li>{tr(
              `এস্টিমেটে ক্যাপের কংক্রিট ${m3(i.capConcrete)} দেওয়া আছে, তাই রড ও লিন কংক্রিট সেই অনুপাতে ধরা হয়েছে।`,
              `The estimate has ${m3(i.capConcrete)} of cap concrete, so the cap steel and lean concrete are scaled to it.`,
            )}</li>}
          </ul>
        </Part>
      )}

      {f.column && (
        <Part title={tr('কলাম (পিলার)', 'Columns')} print={print}>
          <p className={print ? '' : 'mb-2 text-sm'}>{tr(
            `${formatNumber(f.column.count)}টি কলাম, ${f.column.stages.length > 1 ? 'নিচের তলায় ' : ''}${mmText(f.column.width)} × ${mmText(f.column.depth)} মিমি, প্রতি তলায় ${n(f.column.height, 1)} মিটার। একটি কলামের এক তলার রড${f.column.stages.length > 1 ? ' (নিচের তলায়)' : ''}:`,
            `${formatNumber(f.column.count)} columns, ${f.column.stages.length > 1 ? 'at the bottom ' : ''}${mmText(f.column.width)} × ${mmText(f.column.depth)} mm, ${n(f.column.height, 1)} m a floor. Bars in one column for one floor${f.column.stages.length > 1 ? ' (at the bottom)' : ''}:`,
          )}</p>
          <Bars bars={f.column.bars.filter((b) => b.role !== 'starter')} tr={tr} />
          <ul className={`${note} list-disc space-y-0.5 ps-5`}>
            <li>{tr(
              `${f.column.ties.mm} মিমি রিং: প্রতি তলার নিচে ও ওপরে ${mmText(f.column.ties.closeLength)} মিমি জুড়ে ${mmText(f.column.ties.closeAt)} মিমি পরপর, মাঝে ${mmText(f.column.ties.at)} মিমি পরপর; তলাপ্রতি ${f.column.ties.perFloor}টি।`,
              `${f.column.ties.mm} mm ties ${mmText(f.column.ties.closeAt)} mm apart for ${mmText(f.column.ties.closeLength)} mm at the bottom and top of each floor, and ${mmText(f.column.ties.at)} mm apart between: ${f.column.ties.perFloor} a floor.`,
            )}</li>
            {f.column.bars.some((b) => b.role === 'starter') && <li>{tr(
              `প্রতিটি কলামের মূল রড ${f.caps?.raft ? 'পাইল র‍্যাফটের' : 'পাইল ক্যাপের'} ভেতর থেকে শুরু হবে (${f.caps?.raft ? 'র‍্যাফটে' : 'ক্যাপে'} বসানো রড)। প্রতি তলায় রড জোড়া দিতে ${mmText((DETAIL.lap * main.mm) / 1000)} মিমির মতো ওভারল্যাপ।`,
              `Each column’s main bars start inside the ${f.caps?.raft ? 'pile raft' : 'pile cap'} (starter bars), and are joined at every floor with an overlap.`,
            )}</li>}
            {f.column.stages.length > 1 && <li>{tr(
              `ওপরের তলায় কলাম ছোট: ${f.column.stages.map((st) => `${floorRange(st, 'bn')} ${mmText(st.width)} × ${mmText(st.depth)} মিমি, ${st.bars[0].count}টি ${st.bars[0].mm} মিমি রড`).join('; ')}।`,
              `Smaller columns higher up: ${f.column.stages.map((st) => `${floorRange(st, 'en')} ${mmText(st.width)} × ${mmText(st.depth)} mm with ${st.bars[0].count} × ${st.bars[0].mm} mm bars`).join('; ')}.`,
            )}</li>}
            <li>{tr(
              `${formatNumber(f.column.floors)} তলার সব কলাম মিলে রড ${kg(f.column.steelKg)}, অপচয় ছাড়া। পুরো ভবনের এস্টিমেটে এটাই ধরা আছে।${f.column.stages.length > 1 ? '' : ' সব তলায় একই মাপ ধরা।'}`,
              `All columns on ${f.column.floors === 1 ? '1 floor' : `${formatNumber(f.column.floors)} floors`} need ${kg(f.column.steelKg)} of steel before waste. This is what the whole estimate uses.${f.column.stages.length > 1 ? '' : ' Every floor has the same size here.'}`,
            )}</li>
          </ul>
        </Part>
      )}

      <Part title={tr('পাইলিংয়ের খরচ', 'Cost of the piling')} print={print}>
        <table className="table">
          <thead><tr><th>{tr('খাত', 'Item')}</th><th className="num">{tr('পরিমাণ (অপচয়সহ)', 'Quantity (with waste)')}</th><th className="num">{tr('খরচ', 'Cost')}</th></tr></thead>
          <tbody>
            <tr><td colSpan={3} className="font-semibold">{tr('পাইল', 'Piles')}</td></tr>
            <tr><td>{tr(`কংক্রিট ${m3(c.pile.concrete.m3)}: সিমেন্ট`, `Concrete ${m3(c.pile.concrete.m3)}: cement`)}</td><td className="num">{bags(c.pile.concrete.cement)}</td><td className="num">{money(c.pile.concrete.cement * r.cost.rates.cement)}</td></tr>
            <tr><td>{tr('বালি', 'Sand')}</td><td className="num">{m3(c.pile.concrete.sand)}</td><td className="num">{money(c.pile.concrete.sand * r.cost.rates.sand)}</td></tr>
            <tr><td>{tr('পাথর কুচি', 'Stone chips')}</td><td className="num">{m3(c.pile.concrete.stone)}</td><td className="num">{money(c.pile.concrete.stone * r.cost.rates.stone)}</td></tr>
            {c.pile.byBar.map(([mm, w]) => (
              <tr key={mm}><td>{tr(`রড ${mm} মিমি`, `Steel ${mm} mm`)}</td><td className="num">{kg(w)}</td><td className="num">{money(w * r.cost.rates.steel)}</td></tr>
            ))}
            <tr><td>{tr(`পাইলের মালামালে শ্রমিক`, 'Labour on pile materials')}</td><td className="num">{c.pile.labour >= 1 ? `${i.labourPct}%` : tr('পাইলিংয়ের দরে আছে', 'In the piling rate')}</td><td className="num">{money(c.pile.labour)}</td></tr>
            <tr><td>{tr('বোরিং ও পাইলিং কাজ', 'Boring and piling work')}</td><td className="num">{tr(`${n(p.count * p.length, 1)} মি`, `${n(p.count * p.length, 1)} m`)}</td>
              <td className="num">{c.pile.rateMissing ? <b className="text-bad">{tr('দর নেই', 'No rate')}</b> : money(c.pile.work)}</td></tr>
            {c.pile.extra.map((x) => (
              <tr key={x.id}><td>{x.name[lang]}</td><td className="num">{tr(`${formatNumber(x.quantity)}টি`, formatNumber(x.quantity))}</td><td className="num">{money(x.cost)}</td></tr>
            ))}
            <tr className="font-semibold"><td colSpan={2}>{tr('পাইলের মোট', 'Piles in all')}</td><td className="num">{money(c.pile.total)}</td></tr>
            <tr><td colSpan={3} className="font-semibold">{f.caps?.raft ? tr('পাইল র‍্যাফট', 'Pile raft') : tr('পাইল ক্যাপ', 'Pile caps')}</td></tr>
            <tr><td>{tr(`কংক্রিট ও লিন কংক্রিট ${m3(c.cap.concrete.m3)}: সিমেন্ট`, `Concrete and lean concrete ${m3(c.cap.concrete.m3)}: cement`)}</td><td className="num">{bags(c.cap.concrete.cement)}</td><td className="num">{money(c.cap.concrete.cement * r.cost.rates.cement)}</td></tr>
            <tr><td>{tr('বালি', 'Sand')}</td><td className="num">{m3(c.cap.concrete.sand)}</td><td className="num">{money(c.cap.concrete.sand * r.cost.rates.sand)}</td></tr>
            {c.cap.concrete.stone > 0 && <tr><td>{tr('পাথর কুচি', 'Stone chips')}</td><td className="num">{m3(c.cap.concrete.stone)}</td><td className="num">{money(c.cap.concrete.stone * r.cost.rates.stone)}</td></tr>}
            {c.cap.concrete.local_sand > 0 && <tr><td>{tr('লোকাল বালি (লিন কংক্রিটে)', 'Local sand (in the lean concrete)')}</td><td className="num">{m3(c.cap.concrete.local_sand)}</td><td className="num">{money(c.cap.concrete.local_sand * r.cost.rates.local_sand)}</td></tr>}
            {c.cap.concrete.brick_chips > 0 && <tr><td>{tr('ইটের খোয়া', 'Brick chips')}</td><td className="num">{m3(c.cap.concrete.brick_chips)}</td><td className="num">{money(c.cap.concrete.brick_chips * r.cost.rates.brick_chips)}</td></tr>}
            <tr><td>{tr('রড', 'Steel')}</td><td className="num">{kg(c.cap.steel)}</td><td className="num">{money(c.cap.steel * r.cost.rates.steel)}</td></tr>
            <tr><td>{tr('শ্রমিক', 'Labour')}</td><td className="num">{`${i.labourConcrete ?? i.labourPct}%`}</td><td className="num">{money(c.cap.labour)}</td></tr>
            <tr className="font-semibold"><td colSpan={2}>{f.caps?.raft ? tr('পাইল র‍্যাফটের মোট', 'Pile raft in all') : tr('পাইল ক্যাপের মোট', 'Pile caps in all')}</td><td className="num">{money(c.cap.total)}</td></tr>
          </tbody>
          <tfoot><tr><td colSpan={2}>{f.caps?.raft ? tr('পাইল ও পাইল র‍্যাফট মিলে', 'Piles and pile raft') : tr('পাইল ও পাইল ক্যাপ মিলে', 'Piles and pile caps')}</td><td className="num">{money(c.total)}</td></tr></tfoot>
        </table>
        <p className={note}>{tr(
          `${i.waste}% অপচয় ধরা আছে (রডে ${i.wasteSteel ?? i.waste}%)। এই খরচ পুরো ভবনের এস্টিমেটের ভেতরেই আছে, আলাদা যোগ হবে না। ${c.pile.extra.length ? `${c.pile.extra.map((x) => x.name.bn).join(', ')} ওপরে ধরা আছে। ` : ''}${carting ? 'খোঁড়া মাটি সরানো "অন্যান্য কাজ" অংশে। ' : 'খোঁড়া মাটি সরানো এই এস্টিমেটে ধরা হয়নি। '}${noLoadTest ? 'পাইল লোড টেস্ট ধরা হয়নি। ' : ''}ঠিকাদারের যন্ত্রপাতি পাইলিংয়ের দরে ধরা থাকতে হবে।`,
          `Includes ${i.waste}% waste (${i.wasteSteel ?? i.waste}% on steel). This is part of the whole-building estimate, not extra. ${c.pile.extra.length ? `${c.pile.extra.map((x) => x.name.en).join(', ')}: counted above. ` : ''}${carting ? 'Carting away dug soil is under "Other work". ' : 'Carting away dug soil is not in this estimate. '}${noLoadTest ? 'A pile load test is not counted. ' : ''}The contractor's equipment must be in the piling rate.`,
        )}</p>
      </Part>
      <p className={note}>{['pileBarMm', 'pileBars', 'pileTieMm', 'pileTieCloseAt', 'pileTieAt', 'pileCover', 'columnBarMm', 'columnBars', 'columnTieAt'].some((k) => i[k])
        ? tr('যেসব রডের মাপ, সংখ্যা ও দূরত্ব "রডের নকশা" অংশে দেওয়া আছে, সেগুলো প্রকৌশলীর নকশা থেকে নেওয়া। বাকিগুলো প্রচলিত নিয়মে। কাজ প্রকৌশলীর সই করা নকশা মেনে করতে হবে।',
          'The bar sizes, numbers and spacing entered under "Bar design" are the engineer’s; the rest follow common rules. The work must follow the structural engineer’s signed drawings.')
        : tr(
        'রডের সংখ্যা, মাপ ও দূরত্ব প্রচলিত নিয়মে আন্দাজ করা (জাতীয় বিল্ডিং কোডের সর্বনিম্ন মান ও ঢাকার সাধারণ নকশা)। কাঠামো প্রকৌশলীর সই করা নকশায় যা থাকবে, কাজ সেভাবেই হবে।',
        'The bars, sizes and spacing follow common rules (the national building code’s minimums and usual Dhaka drawings). The work must follow the structural engineer’s signed drawings.',
      )}</p>
    </>
  );
}

/** Floors of one column size, counted from the ground floor as floor 1. */
function floorRange(st: { first: number; floors: number }, lang: 'bn' | 'en') {
  const a = st.first + 1; const b = st.first + st.floors;
  return lang === 'bn' ? (a === b ? `নিচ থেকে ${a} নম্বর তলায়` : `নিচ থেকে ${a}–${b} নম্বর তলায়`) : (a === b ? `floor ${a} from the ground:` : `floors ${a}–${b} from the ground:`);
}

export default function PilingEstimate({ inputs, result, sptBoth = null }: { inputs: Inputs; result: Result; sptBoth?: { usual: number; bnbc: number } | null }) {
  const { tr } = useApp();
  if (!result.quantities.foundation.pile) return null;
  return (
    <Card icon={ArrowDownToLine} title={tr('পাইলিংয়ের হিসাব', 'Piling estimate')} subtitle={tr('রড, রিং, কংক্রিট, পাইল ক্যাপ, কলাম আর খরচ', 'Bars, rings, concrete, pile caps, columns and cost')}>
      <div className="overflow-x-auto"><PilingTables inputs={inputs} result={result} sptBoth={sptBoth} /></div>
    </Card>
  );
}
