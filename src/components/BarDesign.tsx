import { Grid3x3 } from 'lucide-react';
/**
 * The bar design of every part, the way an engineer writes it on the drawings: how thick the main bars are, how
 * thick the rings are and how far apart they go near the supports and in the middle, and the cover. Then which parts
 * are cast with stone chips and which with brick chips, and the mix. Shown on the estimate page and printed.
 */
import { useApp } from '../context/App';
import { FRAME } from '../estimator/bars';
import { aggregates, BAND_BARS, LEAN, STONE_FROM_FLOORS, type Inputs, type Result } from '../estimator/calc';
import { isOn } from '../estimator/works';
import { DETAIL, FOOTING, RAFT } from '../estimator/piling';
import { formatNumber } from '../lib/format';
import { Card, TableScroll } from './ui';

type Tr = (bn: string, en: string) => string;
const mm = (m: number) => formatNumber(Math.round(m * 1000));

/** The usual name of a concrete mix from its cement per m³. */
export function mixName(cementPerM3: number): [string, string] {
  if (Math.abs(cementPerM3 - 8) <= 0.3) return ['1:1.5:3', '1:1.5:3'];
  if (Math.abs(cementPerM3 - 6.3) <= 0.3) return ['1:2:4', '1:2:4'];
  if (Math.abs(cementPerM3 - 10) <= 0.4) return ['1:1:2', '1:1:2'];
  return [`প্রতি ঘনমিটারে ${formatNumber(cementPerM3)} ব্যাগ সিমেন্ট`, `${formatNumber(cementPerM3)} bags of cement a m³`];
}

interface Row { part: [string, string]; main: [string, string]; rings: [string, string]; close: [string, string]; middle: [string, string]; cover: number }

function rows(r: Result): Row[] {
  const f = r.quantities.foundation;
  const fr = r.quantities.frame;
  const dash: [string, string] = ['—', '—'];
  const out: Row[] = [];
  if (f.pile) {
    const p = f.pile;
    const m = p.bars[0];
    out.push({
      part: ['পাইল', 'Piles'], main: [`${m.count}টি ${m.mm} মিমি`, `${m.count} × ${m.mm} mm`],
      rings: p.ties.kind === 'spiral' ? [`${p.ties.mm} মিমি স্পাইরাল`, `${p.ties.mm} mm spiral`] : [`${p.ties.mm} মিমি রিং`, `${p.ties.mm} mm ties`],
      close: [`${mm(p.ties.closeAt)} মিমি (${p.ties.ends === 1 ? 'ওপরের' : 'দুই মাথার'} ${formatNumber(Number(p.ties.closeLength.toFixed(1)))} মি)`, `${mm(p.ties.closeAt)} mm (${p.ties.ends === 1 ? 'top' : 'each end'} ${formatNumber(Number(p.ties.closeLength.toFixed(1)))} m)`],
      middle: [`${mm(p.ties.at)} মিমি`, `${mm(p.ties.at)} mm`], cover: p.cover,
    });
  }
  if (f.caps?.raft && f.caps.footing) {
    out.push({
      part: ['র‍্যাফট', 'Raft'], main: [`নিচে ${RAFT.bottom} মিমি, দুই দিকে`, `${RAFT.bottom} mm at the bottom, both ways`],
      rings: [`ওপরে ${RAFT.top} মিমি, দুই দিকে`, `${RAFT.top} mm at the top, both ways`], close: [`${mm(RAFT.at)} মিমি পরপর`, `${mm(RAFT.at)} mm apart`], middle: ['—', '—'], cover: FOOTING.cover,
    });
  } else if (f.caps?.footing && f.caps.combined) {
    const bars = [...new Set(f.caps.groups.map((x) => x.bars[0].mm))].join('/');
    out.push({
      part: ['কম্বাইন্ড ফুটিং', 'Combined footings'], main: [`নিচে ${bars} মিমি, দুই দিকে`, `${bars} mm at the bottom, both ways`],
      rings: [`ওপরে ${RAFT.top} মিমি, লম্বালম্বি`, `${RAFT.top} mm at the top, along`], close: [`${mm(FOOTING.at)} মিমি পরপর`, `${mm(FOOTING.at)} mm apart`], middle: ['—', '—'], cover: FOOTING.cover,
    });
  } else if (f.caps?.footing) {
    const g = f.caps.groups;
    const bars = [...new Set(g.map((x) => x.bars[0].mm))].join('/');
    out.push({
      part: ['ফুটিং', 'Footings'], main: [`নিচে ${bars} মিমি, দুই দিকে`, `${bars} mm at the bottom, both ways`],
      rings: ['—', '—'], close: [`${mm(FOOTING.at)} মিমি পরপর`, `${mm(FOOTING.at)} mm apart`], middle: ['—', '—'], cover: FOOTING.cover,
    });
  } else if (f.caps) {
    const c = DETAIL.cap;
    out.push({
      part: f.caps.raft ? ['পাইল র‍্যাফট', 'Pile raft'] : ['পাইল ক্যাপ', 'Pile caps'], main: [`নিচে ${c.bottom} মিমি, দুই দিকে`, `${c.bottom} mm at the bottom, both ways`],
      rings: [`ওপরে ${c.top} মিমি, দুই দিকে`, `${c.top} mm at the top, both ways`],
      close: [`নিচে ${mm(c.bottomAt)} মিমি পরপর`, `bottom ${mm(c.bottomAt)} mm apart`], middle: [`ওপরে ${mm(c.topAt)} মিমি পরপর`, `top ${mm(c.topAt)} mm apart`], cover: c.cover,
    });
  }
  if (f.column) {
    // One row for each column size, from the ground up (smaller columns higher up).
    const many = f.column.stages.length > 1;
    for (const c of f.column.stages) {
      const m = c.bars[0];
      const a = c.first + 1; const b = c.first + c.floors;
      const floors: [string, string] = a === b ? [`নিচ থেকে ${a} নম্বর তলা`, `floor ${a} from the ground`] : [`নিচ থেকে ${a}–${b} নম্বর তলা`, `floors ${a}–${b} from the ground`];
      out.push({
        part: many ? [`কলাম, ${floors[0]}, ${mm(c.width)} × ${mm(c.depth)} মিমি`, `Columns, ${floors[1]}, ${mm(c.width)} × ${mm(c.depth)} mm`] : ['কলাম', 'Columns'],
        main: [`${m.count}টি ${m.mm} মিমি`, `${m.count} × ${m.mm} mm`], rings: [`${c.ties.mm} মিমি রিং`, `${c.ties.mm} mm ties`],
        close: [`${mm(c.ties.closeAt)} মিমি (ছাদ ও মেঝের কাছে ${mm(c.ties.closeLength)} মিমি)`, `${mm(c.ties.closeAt)} mm (${mm(c.ties.closeLength)} mm at each floor)`],
        middle: [`${mm(c.ties.at)} মিমি`, `${mm(c.ties.at)} mm`], cover: DETAIL.column.cover,
      });
    }
  }
  const beam = (part: [string, string], d: NonNullable<typeof fr.beam>) => out.push({
    part,
    main: d.topExtra > 0
      ? [`নিচে ${d.bottom}টি, ওপরে ${d.top}টি ${d.main} মিমি; কলামের কাছে ওপরে আরও ${d.topExtra}টি`, `${d.bottom} bottom and ${d.top} top × ${d.main} mm; ${d.topExtra} more on top near the columns`]
      : [`নিচে ${d.bottom}টি, ওপরে ${d.top}টি ${d.main} মিমি`, `${d.bottom} bottom and ${d.top} top × ${d.main} mm`],
    rings: [`${d.rings.mm} মিমি রিং, দুই পা`, `${d.rings.mm} mm rings, two legs`],
    close: [`${mm(d.rings.closeAt)} মিমি (কলামের মুখ থেকে ${mm(d.rings.closeLength)} মিমি)`, `${mm(d.rings.closeAt)} mm (${mm(d.rings.closeLength)} mm from the column face)`],
    middle: [`${mm(d.rings.at)} মিমি`, `${mm(d.rings.at)} mm`], cover: d.cover,
  });
  if (fr.gradeBeam) beam(['গ্রেড বিম', 'Grade beams'], fr.gradeBeam);
  if (fr.beam) beam(['বিম', 'Beams'], fr.beam);
  if (fr.slab) {
    const s = fr.slab;
    out.push({
      part: ['ছাদ (স্ল্যাব)', 'Slabs'], main: [`${s.mm} মিমি, ছোট দিকে ${mm(s.at)} মিমি পরপর`, `${s.mm} mm, ${mm(s.at)} mm apart across the short span`],
      rings: [`লম্বা দিকে ${s.mm} মিমি ${mm(s.longAt)} মিমি পরপর`, `${s.mm} mm ${mm(s.longAt)} mm apart along the long span`],
      close: r.volumes.strip
        ? [`দেয়ালের ওপরে বাড়তি ${s.mm} মিমি ${mm(s.topAt)} মিমি পরপর, স্প্যানের চার ভাগের এক ভাগ পর্যন্ত`, `extra ${s.mm} mm on top over the walls, ${mm(s.topAt)} mm apart, a quarter of the span`]
        : [`বিমের ওপরে বাড়তি ${s.mm} মিমি ${mm(s.topAt)} মিমি পরপর, স্প্যানের চার ভাগের এক ভাগ পর্যন্ত`, `extra ${s.mm} mm on top over the beams, ${mm(s.topAt)} mm apart, a quarter of the span`],
      middle: dash, cover: 0.02,
    });
  }
  if (fr.ground) out.push({ part: ['নিচতলার মেঝে', 'Ground floor'], main: [`${fr.ground.mm} মিমি, দুই দিকে ${mm(fr.ground.at)} মিমি পরপর`, `${fr.ground.mm} mm, ${mm(fr.ground.at)} mm apart both ways`], rings: dash, close: dash, middle: dash, cover: 0.04 });
  const st = FRAME.stair;
  if (r.volumes.concrete.stair > 0) {
    out.push({
      part: ['সিঁড়ি', 'Stairs'], main: [`${st.mainMm} মিমি, ${mm(st.mainAt)} মিমি পরপর`, `${st.mainMm} mm, ${mm(st.mainAt)} mm apart`],
      rings: [`আড়াআড়ি ${st.crossMm} মিমি ${mm(st.crossAt)} মিমি পরপর`, `${st.crossMm} mm across, ${mm(st.crossAt)} mm apart`], close: dash, middle: dash, cover: 0.025,
    });
  }
  // The band on load-bearing walls and the lintels over the openings (calc.ts BAND_BARS).
  if (fr.bandKg > 0) {
    const b = BAND_BARS;
    out.push({
      part: r.volumes.bandLength > 0 ? ['ব্যান্ড ও লিন্টেল', 'Band and lintels'] : ['লিন্টেল', 'Lintels'],
      main: [`${b.mainBars}টি ${b.mainMm} মিমি`, `${b.mainBars} × ${b.mainMm} mm`], rings: [`${b.ringMm} মিমি রিং`, `${b.ringMm} mm rings`],
      close: [`${mm(b.ringAt)} মিমি পরপর`, `${mm(b.ringAt)} mm apart`], middle: [`${mm(b.ringAt)} মিমি`, `${mm(b.ringAt)} mm`], cover: 0.025,
    });
  }
  if (r.volumes.concrete.liftWall > 0) {
    const l = FRAME.lift;
    out.push({ part: ['লিফট ও কোরের দেয়াল', 'Lift and core walls'], main: [`${l.mm} মিমি, দুই মুখে, ${mm(l.at)} মিমি পরপর`, `${l.mm} mm on both faces, ${mm(l.at)} mm apart`], rings: [`আড়াআড়ি একই`, 'the same across'], close: dash, middle: dash, cover: 0.025 });
  }
  return out;
}

export function BarDesignTables({ inputs: i, result: r, print = false }: { inputs: Inputs; result: Result; print?: boolean }) {
  const { tr } = useApp();
  const t: Tr = tr;
  const list = rows(r);
  const agg = aggregates(i);
  const lb = Boolean(r.volumes.strip);
  const frameParts = Boolean(r.quantities.foundation.column || r.quantities.frame.beam);
  // The overlap where bars are joined, for the largest bar used (combined round, phase 3 item 14).
  const largest = Math.max(...list.map((x) => Number(/(\d+) mm/.exec(x.main[1])?.[1] ?? 0)), 0);
  const mix = mixName(i.cementPerM3);
  // Cement in 1 m³ of wet mortar: about 7.3 bags for 1:4 and 5.2 for 1:6.
  const mortarMix = i.mortarCement >= 6.3 ? '1:4' : i.mortarCement >= 4.6 ? '1:6' : '1:8';
  const coarse = (a: 'stone' | 'brick') => (a === 'stone' ? t('পাথর কুচি', 'Stone chips') : t('ইটের খোয়া', 'Brick chips'));
  const note = print ? 'mt-1 text-xs text-muted' : 'mt-2 text-sm text-muted';
  const frameWhy = agg.auto
    ? (agg.frame === 'stone'
      ? t(`${i.floors} তলা, তাই পাথর (${STONE_FROM_FLOORS} তলা থেকে পাথর)। বেশি শক্ত কংক্রিট লাগে।`, `${i.floors} ${i.floors === 1 ? 'floor' : 'floors'}, so stone (stone from ${STONE_FROM_FLOORS} floors). It needs stronger concrete.`)
      : t(`${i.floors} তলা, তাই খোয়া চলবে (${STONE_FROM_FLOORS} তলার কমে)। খরচ কম।`, `${i.floors} ${i.floors === 1 ? 'floor' : 'floors'}, so brick chips will do (below ${STONE_FROM_FLOORS} floors). It costs less.`))
    : t('প্রকৌশলী বেছে নিয়েছেন।', 'Chosen by the engineer.');
  const aggRows: [string, string, string, string][] = [
    ...(r.quantities.foundation.pile ? [[t('পাইল', 'Piles'), coarse('stone'), mix[0], t('মাটির নিচে পানিতে ঢালাই হয়; খোয়া পানি টেনে নরম হয়, তাই সবসময় পাথর।', 'Cast under water in the ground; brick chips soak up water and weaken, so always stone.')] as [string, string, string, string]] : []),
    [lb ? t('ব্যান্ড, লিন্টেল ও ছাদ', 'Band, lintels and roof') : t('ক্যাপ, গ্রেড বিম, কলাম, বিম, ছাদ, সিঁড়ি', 'Caps, grade beams, columns, beams, slabs, stairs'), coarse(agg.frame), mix[0],
      `${frameWhy} ${t('পুরো কাঠামোয় একই রকম, নইলে জোড়ায় ফাটল ধরে।', 'The same in the whole frame, or the joints crack.')}`],
    [lb ? t('লিন কংক্রিট (ফুটিং ও মেঝের নিচে)', 'Lean concrete (under the footing and the floor)') : t('লিন কংক্রিট (ক্যাপ, গ্রেড বিম ও মেঝের নিচে)', 'Lean concrete (under caps, grade beams and the floor)'), coarse('brick'), '1:3:6',
      t(`শুধু সমান ও পরিষ্কার তল দেয়; ভার নেয় না। প্রতি ঘনমিটারে ${LEAN.cement} ব্যাগ সিমেন্ট।`, `Only gives a clean, level base and carries no load. ${LEAN.cement} bags of cement a m³.`)],
    // Only with a tank counted (combined round: their own switches).
    ...(isOn(i, 'withWaterTank') || isOn(i, 'withSeptic') ? [[t('পানির ট্যাংক ও সেপটিক ট্যাংক', 'Water and septic tanks'), coarse('stone'), '1:1.5:3', t('পানি আটকে রাখতে ঘন কংক্রিট লাগে।', 'Holding water needs dense concrete.')] as [string, string, string, string]] : []),
    [t('গাঁথনি ও প্লাস্টার', 'Brickwork and plaster'), t('লোকাল বালি', 'Local sand'), t(`গাঁথনি ${mortarMix}, প্লাস্টার 1:4`, `Brickwork ${mortarMix}, plaster 1:4`), t('মিহি বালি মসলাকে মসৃণ রাখে। ঢালাইয়ে সবসময় মোটা সিলেট বালি।', 'Fine sand keeps mortar smooth. Concrete always takes coarse Sylhet sand.')],
  ];
  const body = (
    <>
      <TableScroll>
        <table className="table min-w-[44rem]">
          <thead>
            <tr>
              <th>{t('অংশ', 'Part')}</th><th>{t('মূল রড', 'Main bars')}</th><th>{t('রিং বা আড়াআড়ি রড', 'Rings or bars across')}</th>
              <th>{t('মাথার দিকে / কলামের কাছে', 'Near the ends / columns')}</th><th>{t('মাঝের অংশে', 'In the middle')}</th><th className="num">{t('কভার', 'Cover')}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.part[1]}>
                <td className="font-semibold">{t(...x.part)}</td><td className="whitespace-normal!">{t(...x.main)}</td><td className="whitespace-normal!">{t(...x.rings)}</td>
                <td className="whitespace-normal!">{t(...x.close)}</td><td className="whitespace-normal!">{t(...x.middle)}</td><td className="num">{t(`${mm(x.cover)} মিমি`, `${mm(x.cover)} mm`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <ul className={`${note} list-disc space-y-0.5 ps-5`}>
        {frameParts && <><li>{t('কলাম আর বিমের জোড়ার কাছে ভূমিকম্পে সবচেয়ে বেশি টান পড়ে, তাই সেখানে রিং ঘন। বিমে কলামের মুখ থেকে বিমের গভীরতার দ্বিগুণ পর্যন্ত, কলামে প্রতি তলার ওপরে ও নিচে।',
          'The joints between columns and beams take the most force in an earthquake, so the rings are closer there: in a beam up to twice its depth from the column face, and in a column above and below each floor.')}</li>
        <li>{t('বিমের রিং কাছে: d/4, মূল রডের 8 গুণ, রিংয়ের রডের 24 গুণ বা 300 মিমির মধ্যে যেটি কম। মাঝে: d/2 বা 300 মিমি। (d = বিমের কার্যকর গভীরতা)',
          'Beam rings near the columns: d/4, 8 main bar sizes, 24 ring sizes or 300 mm, whichever is least. In the middle: d/2 or 300 mm. (d = the effective depth of the beam)')}</li></>}
        <li>{t(`রিংয়ের দুই মাথা 135° বাঁকিয়ে ভেতরে ঢোকাতে হবে। রড জোড়া দিতে রডের মাপের 50 গুণ ওভারল্যাপ${largest ? ` (${largest} মিমি রডে ${formatNumber(50 * largest)} মিমি)` : ''}${frameParts ? ', আর জোড়া কলাম বা বিমের মাঝের অংশে, জোড়ার কাছে নয়' : ''}।`,
          `Both ends of every ring are bent 135° into the core. Bars are joined with an overlap of 50 bar sizes${largest ? ` (${formatNumber(50 * largest)} mm for the ${largest} mm bars)` : ''}${frameParts ? ', in the middle part of a column or beam, not near a joint' : ''}.`)}</li>
        <li>{t('ছাদের রড কখনো ছাদের পুরুত্বের 3 গুণ বা 450 মিমির বেশি দূরে নয়, আর দুই দিকেই অন্তত 0.18%।', 'Slab bars are never more than 3 times the slab thickness or 450 mm apart, and at least 0.18% each way.')}</li>
        <li>{t('এটি বাজেটের জন্য প্রচলিত নিয়ম (BNBC 2020 ও আমেরিকান কংক্রিট কোড অনুযায়ী)। কাজ হবে প্রকৌশলীর সই করা নকশা অনুযায়ী; নকশার মাপ "রডের নকশা" অংশে বসালে হিসাবও সেই মাপে হবে।',
          'These are the usual rules for a budget (ACI 318 and BNBC 2020). The work follows the engineer’s signed drawings; enter their sizes under "Bar design" and the estimate uses them.')}</li>
      </ul>
      <h3 className={print ? 'mt-3 mb-1 font-semibold text-night' : 'mt-5 mb-2 font-semibold'}>{t('কোথায় পাথর, কোথায় খোয়া', 'Where stone and where brick chips')}</h3>
      <TableScroll>
        <table className="table min-w-[40rem]">
          <thead><tr><th>{t('কাজ', 'Work')}</th><th>{t('পাথর না খোয়া', 'Stone or brick chips')}</th><th>{t('মিশ্রণ', 'Mix')}</th><th>{t('কেন', 'Why')}</th></tr></thead>
          <tbody>{aggRows.map(([a, b, c, d]) => <tr key={a}><td className="font-semibold whitespace-normal!">{a}</td><td>{b}</td><td>{c}</td><td className="whitespace-normal!">{d}</td></tr>)}</tbody>
        </table>
      </TableScroll>
      <p className={note}>{t('খোয়া হতে হবে প্রথম শ্রেণির বা পিকেট ঝামা ইটের, ধুলা ও মাটি ছাড়া, ঢালাইয়ের আগে ভিজিয়ে নেওয়া। পাথর ¾ ইঞ্চি (20 মিমি), ধোয়া।',
        'Brick chips must come from first-class or picked jhama bricks, free of dust and soil, and be soaked before casting. Stone is ¾ inch (20 mm), washed.')}</p>
    </>
  );
  return print ? body : <Card icon={Grid3x3} title={t('রডের নকশা ও পাথর-খোয়া', 'Bar design, stone and brick chips')} subtitle={t('কোন রড কত মোটা, রিং কত দূরে দূরে', 'How thick each bar is and how far apart the rings go')}>{body}</Card>;
}
