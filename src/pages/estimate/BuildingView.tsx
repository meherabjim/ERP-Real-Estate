/**
 * The building view panel (design round, 2026-12-20): at the top of the estimate, beside the values on a wide
 * screen and above them on a narrow one. Tabs: the plot, the floor plan (two or three options, the parking floor,
 * or the architect's drawing), 3D, the section. It follows the values about 300 ms after they change. The plan's
 * walls are shown beside the estimate's, and "Use this plan's walls" puts them into the estimate. PDF and DXF of
 * the same drawings. For the estimate only, not for construction.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Check, ChevronDown, ChevronUp, Download, Maximize2, Minimize2, Ruler, Settings2, X } from 'lucide-react';
import { useApp, useData } from '../../context/App';
import { Dialog, Notice } from '../../components/ui';
import { ViewSvg } from '../../components/view/ViewSvg';
import { buildingViews } from '../../estimator/view';
import { drawingView } from '../../estimator/view/drawingPlan';
import { rulesFrom, DEFAULT_RULES, type DesignRules, type RoomMinRow, type SetbackRow } from '../../estimator/view/rules';
import { num, pick, sizeText, SQFT_PER_M2, type View } from '../../estimator/view/scene';
import { partsOf } from '../../estimator/view/plan';
import type { TextPicture } from '../../estimator/view/exportView';
import { columnGrid } from '../../estimator/piling';
import { groundUse, type Inputs, type Result } from '../../estimator/calc';
import type { BuildingModel } from '../../estimator/buildingModel';
import type { DrawingReading } from '../../estimator/dxf';
import { today } from '../../lib/format';

const Building3D = lazy(() => import('../../components/view/Building3D'));

type Tab = 'plot' | 'plan' | '3d' | 'section';
const DELAY_MS = 300;
const round1 = (x: number) => Math.round(x * 10) / 10;
const roomArea = (q: Parameters<typeof partsOf>[0]) => partsOf(q).reduce((a, r) => a + r.w * r.h, 0);

/** A Bangla text drawn by the browser (which shapes it right), for the PDF; the same text is drawn once. */
const painted = new Map<string, TextPicture>();
let fontReady: Promise<unknown> | null = null;
async function paint(text: string, sizeMm: number, color: string, bold: boolean): Promise<TextPicture> {
  const key = `${text}|${sizeMm}|${color}|${bold}`;
  const hit = painted.get(key);
  if (hit) return hit;
  const pxPerMm = 12;
  const size = sizeMm * pxPerMm;
  const font = `${bold ? 700 : 400} ${size}px "Noto Sans Bengali Variable", "Noto Sans Bengali", sans-serif`;
  fontReady ??= Promise.all([document.fonts.load('400 16px "Noto Sans Bengali Variable"', 'ক'), document.fonts.load('700 16px "Noto Sans Bengali Variable"', 'ক')]).catch(() => undefined);
  await fontReady;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  const m = ctx.measureText(text);
  const asc = Math.ceil(m.actualBoundingBoxAscent || size * 0.95) + 3;
  const desc = Math.ceil(m.actualBoundingBoxDescent || size * 0.35) + 3;
  c.width = Math.ceil(m.width) + 4; c.height = asc + desc;
  ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 2, asc);
  const bin = atob(c.toDataURL('image/png').split(',')[1]);
  const png = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k += 1) png[k] = bin.charCodeAt(k);
  const pic = { png, width: c.width, height: c.height, baseline: asc, pxPerMm };
  painted.set(key, pic);
  return pic;
}

function useLater<T>(value: T, ms: number): T {
  const [later, setLater] = useState(value);
  useEffect(() => { const t = setTimeout(() => setLater(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return later;
}

export interface BuildingViewProps {
  inputs: Inputs;
  result: Result;
  model: BuildingModel;
  drawing: DrawingReading | null;
  title: string;
  waterTableM: number | null;
  isAdmin: boolean;
  /** Puts the plan's measured walls and openings into the estimate, or takes them out (null). */
  onUsePlan: (patch: Inputs) => void;
}

export function BuildingView(p: BuildingViewProps) {
  const { tr, lang, backend, run, refresh } = useApp();
  const [tab, setTab] = useState<Tab>('plot');
  const [optionId, setOptionId] = useState<string>('middle');
  const [floorShown, setFloorShown] = useState<'typical' | 'parking'>('typical');
  const [full, setFull] = useState(false);
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const canvasReady = useRef<(() => void) | null>(null);
  const rows = useData('design-tables', (b) => b.select<{ key: string; rows: unknown }>('design_tables')).data;
  const rules: DesignRules = useMemo(() => rulesFrom(rows), [rows]);
  const later = useLater({ inputs: p.inputs, result: p.result, model: p.model, drawing: p.drawing }, DELAY_MS);
  const views = useMemo(() => buildingViews({ inputs: later.inputs, result: later.result, model: later.model, rules, lang, waterTableM: p.waterTableM }),
    [later, rules, lang, p.waterTableM]);
  const drawn = useMemo(() => (later.drawing ? drawingView(later.drawing, lang) : null), [later.drawing, lang]);
  const option = views.options.find((o) => o.id === optionId) ?? views.options[0];
  const useDrawing = drawn !== null && optionId === 'drawing';
  useEffect(() => { if (drawn) setOptionId('drawing'); }, [drawn !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!full) return undefined;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [full]);

  const parking = groundUse(later.inputs) === 'parking';
  const planView: View = useDrawing ? drawn! : floorShown === 'parking' && option.parking ? option.parking : option.view;
  const grid = columnGrid(later.inputs);
  const columns = {
    x: Array.from({ length: grid.columnsX }, (_, k) => Math.min(grid.lengthM - 0.15, Math.max(0.15, (grid.lengthM * k) / (grid.columnsX - 1)))),
    y: Array.from({ length: grid.columnsY }, (_, k) => Math.min(grid.widthM - 0.15, Math.max(0.15, (grid.widthM * k) / (grid.columnsY - 1)))),
    size: Number(later.inputs.columnWidth) || 0.3,
  };
  const floors = Math.max(1, Math.round(Number(later.inputs.floors) || 1));
  const floorH = Number(later.inputs.columnHeight) || 3;
  const height = full ? Math.max(420, (typeof window !== 'undefined' ? window.innerHeight : 800) - 260) : 420;

  // The plan's walls against the estimate's.
  const planWall = useDrawing ? later.drawing!.wallLengthM : option.wallM;
  const inUse = Number(p.inputs.planWallLength) > 0;
  const gap = option.estimateWallM > 0 ? Math.round(((planWall - option.estimateWallM) / option.estimateWallM) * 100) : 0;

  async function snapshot(): Promise<{ png: Uint8Array; width: number; height: number } | null> {
    // A canvas from an earlier visit to the 3D tab is gone from the page and draws nothing.
    if (!canvas.current?.isConnected) {
      canvas.current = null;
      // Open the 3D tab long enough to draw it once.
      const was = tab;
      setTab('3d');
      await new Promise<void>((done) => { canvasReady.current = done; setTimeout(done, 6000); });
      await new Promise((r) => setTimeout(r, 1500));
      const shot = canvas.current ? await toPng(canvas.current) : null;
      setTab(was);
      return shot;
    }
    return toPng(canvas.current!);
  }
  async function toPng(c: HTMLCanvasElement) {
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png'));
    return blob ? { png: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height } : null;
  }
  async function save(kind: 'pdf' | 'dxf') {
    setBusy(true);
    try {
      const out = await import('../../estimator/view/exportView');
      // The plot, the floor plan chosen (or the architect's drawing), the parking floor, the section.
      const sheets = [views.site.view, useDrawing ? drawn! : option.view, ...(option.parking && !useDrawing ? [option.parking] : []), views.section];
      let data: Uint8Array | string;
      if (kind === 'pdf') {
        const shot = await snapshot();
        data = await out.viewsPdf(sheets, { lang, estimate: p.title || tr('এস্টিমেট', 'Estimate'), date: today(), summary: views.summary, snapshot: shot, paint });
      } else {
        // The DXF in English: CAD programs seldom have a Bangla font.
        const en = buildingViews({ inputs: later.inputs, result: later.result, model: later.model, rules, lang: 'en', waterTableM: p.waterTableM });
        const enOption = en.options.find((o) => o.id === option.id) ?? en.options[0];
        const enDrawn = useDrawing && later.drawing ? drawingView(later.drawing, 'en') : null;
        data = await out.viewsDxf([en.site.view, ...(enDrawn ? [enDrawn] : [enOption.view]), ...(enOption.parking && !enDrawn ? [enOption.parking] : []), en.section]);
      }
      const blob = new Blob([data as BlobPart], { type: kind === 'pdf' ? 'application/pdf' : 'application/dxf' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(p.title || 'estimate').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'estimate'} drawings.${kind}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } finally { setBusy(false); }
  }

  const tabs: [Tab, string][] = [['plot', tr('জমি', 'Plot')], ['plan', tr('তলার নকশা', 'Floor plan')], ['3d', tr('ত্রিমাত্রিক', '3D')], ['section', tr('সেকশন', 'Section')]];
  const shell = full ? 'fixed inset-0 z-50 overflow-y-auto bg-surface p-4 sm:p-6' : 'rounded-xl border border-line bg-surface p-3 shadow-sm sm:p-4';
  return (
    <section className={shell} aria-label={tr('ভবনের ছবি', 'Building view')} data-testid="building-view">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Box size={20} className="text-accent" aria-hidden />{tr('ভবনের ছবি', 'Building view')}</h2>
          <p className="mt-0.5 text-sm font-medium" data-testid="view-summary">{views.summary}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {p.isAdmin && <button type="button" className="btn-ghost inline-flex min-h-11 items-center gap-1 px-2 text-sm" onClick={() => setEditing(true)} title={tr('নকশার নিয়ম', 'Drawing rules')}><Settings2 size={18} aria-hidden /><span className="sr-only sm:not-sr-only">{tr('নিয়ম', 'Rules')}</span></button>}
          <button type="button" className="btn-ghost inline-flex size-11 items-center justify-center" onClick={() => setFull((f) => !f)} aria-label={full ? tr('ছোট করুন', 'Exit full screen') : tr('পুরো পর্দায়', 'Full screen')} title={full ? tr('ছোট করুন', 'Exit full screen') : tr('পুরো পর্দায়', 'Full screen')}>{full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>
          {!full && <button type="button" className="btn-ghost inline-flex size-11 items-center justify-center" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? tr('লুকান', 'Hide') : tr('দেখান', 'Show')}>{open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>}
        </div>
      </div>
      {(open || full) && (
        <>
          <div role="tablist" className="mt-2 flex gap-1 overflow-x-auto border-b border-line">
            {tabs.map(([id, name]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} data-tab={id}
                className={`min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium whitespace-nowrap ${tab === id ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'}`}>{name}</button>
            ))}
          </div>
          <div className="mt-3" role="tabpanel">
            {tab === 'plot' && <ViewSvg view={views.site.view} lang={lang} height={height} label={pick(lang, views.site.view.title)} />}
            {tab === 'plan' && (
              <>
                <div className="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr('নকশা বেছে নিন', 'Choose a layout')}>
                  {drawn && <button type="button" role="radio" aria-checked={useDrawing} className={`rounded-full border px-3 py-1.5 text-sm ${useDrawing ? 'border-accent bg-accent text-on-accent' : 'border-line hover:border-accent'}`} onClick={() => setOptionId('drawing')}>{tr('স্থপতির নকশা', "Architect's drawing")}</button>}
                  {(views.options.length > 1 || drawn) && views.options.map((o) => (
                    <button key={o.id} type="button" role="radio" aria-checked={!useDrawing && option.id === o.id} data-option={o.id}
                      className={`rounded-full border px-3 py-1.5 text-sm ${!useDrawing && option.id === o.id ? 'border-accent bg-accent text-on-accent' : 'border-line hover:border-accent'}`}
                      onClick={() => setOptionId(o.id)}>{pick(lang, o.name)}</button>
                  ))}
                  {parking && !useDrawing && option.parking && (
                    <button type="button" className={`rounded-full border px-3 py-1.5 text-sm ${floorShown === 'parking' ? 'border-accent bg-accent text-on-accent' : 'border-line hover:border-accent'}`}
                      aria-pressed={floorShown === 'parking'} onClick={() => setFloorShown((f) => (f === 'parking' ? 'typical' : 'parking'))}>{tr('নিচতলা: পার্কিং', 'Ground floor: parking')}</button>
                  )}
                </div>
                <ViewSvg view={planView} lang={lang} height={height} label={pick(lang, planView.title)} />
                {!useDrawing && floorShown === 'typical' && (
                  <details className="mt-2 text-sm" data-testid="room-list">
                    <summary className="cursor-pointer font-medium">{tr('ঘরের নাম ও মাপ', 'Rooms and sizes')}{option.rooms.some((q) => q.flat === 2) ? tr(' (প্রথম ফ্ল্যাট; অন্যগুলোও একই রকম)', ' (the first flat; the others are alike)') : ''}</summary>
                    <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
                      {option.rooms.filter((q) => q.flat === 1 || q.flat === null).map((q, k) => (
                        <li key={k}>{pick(lang, q.name)}: {sizeText(lang, q.r.w, q.r.h)}, {num(lang, Math.round(roomArea(q) * SQFT_PER_M2))} {tr('বর্গফুট', 'sq ft')}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {/* The plan's walls beside the estimate's. */}
                <div className="mt-3 rounded-lg bg-sunken p-3 text-sm" data-testid="wall-gap">
                  <p className="flex items-center gap-1.5 font-semibold"><Ruler size={16} aria-hidden />{tr('দেয়াল: নকশা বনাম এস্টিমেট', 'Walls: plan and estimate')}</p>
                  <p className="mt-1">{tr(
                    `প্রতি তলায় নকশায় দেয়াল ${num('bn', round1(planWall))} মি, এস্টিমেটে ${num('bn', round1(option.estimateWallM))} মি (${gap >= 0 ? `${num('bn', gap)}% বেশি` : `${num('bn', -gap)}% কম`})। দরজা-জানালা নকশায় ${num('bn', round1(option.openingM2))} বর্গমিটার, এস্টিমেটে ${num('bn', round1(option.estimateOpeningM2))} বর্গমিটার।`,
                    `On each floor the plan has ${round1(planWall)} m of walls, the estimate ${round1(option.estimateWallM)} m (${gap >= 0 ? `${gap}% more` : `${-gap}% less`}). Doors and windows: ${round1(option.openingM2)} m² in the plan, ${round1(option.estimateOpeningM2)} m² in the estimate.`)}</p>
                  {inUse
                    ? <p className="mt-2 flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-1 text-good"><Check size={16} aria-hidden />{tr(`এস্টিমেটে এখন নকশার দেয়াল (${num('bn', Number(p.inputs.planWallLength))} মি) ধরা আছে।`, `The estimate now uses the plan's walls (${Number(p.inputs.planWallLength)} m).`)}</span>
                      <button type="button" className="btn" onClick={() => p.onUsePlan({ planWallLength: null, openingArea: null })}><X size={16} aria-hidden />{tr('আগের হিসাবে ফিরুন', 'Go back to the worked-out walls')}</button></p>
                    : <button type="button" className="btn mt-2" data-testid="use-plan-walls" onClick={() => p.onUsePlan(useDrawing ? { planWallLength: round1(planWall) } : { planWallLength: round1(planWall), openingArea: round1(option.openingM2) })}>{tr('এই নকশার দেয়াল নিন', "Use this plan's walls")}</button>}
                  <p className="mt-1 text-muted">{tr('বোতাম চাপলে পরিমাণ ও খরচ এই নকশা অনুযায়ী বদলাবে।', 'Pressing it changes the quantities and cost to follow this plan.')}</p>
                </div>
                {!useDrawing && (
                  <ul className="mt-3 space-y-1 text-sm" data-testid="plan-checks">
                    {option.checks.map((c, k) => (
                      <li key={k} className={`flex gap-1.5 ${c.ok ? '' : 'font-medium text-bad'}`} data-ok={c.ok ? 'yes' : 'no'}>
                        {c.ok ? <Check size={16} className="mt-0.5 shrink-0 text-good" aria-label={tr('ঠিক আছে', 'Met')} /> : <X size={16} className="mt-0.5 shrink-0" aria-label={tr('ঠিক নেই', 'Not met')} />}
                        <span>{pick(lang, c.text)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {tab === '3d' && (
              <div style={{ height }} className="overflow-hidden rounded-lg border border-line">
                <Suspense fallback={<p className="p-4 text-sm text-muted">{tr('ত্রিমাত্রিক ছবি আসছে…', 'Loading the 3D view…')}</p>}>
                  <Building3D option={option} floors={floors} floorH={floorH} parking={parking} columns={columns} label={views.summary}
                    onCanvas={(c) => { canvas.current = c; canvasReady.current?.(); canvasReady.current = null; }} />
                </Suspense>
              </div>
            )}
            {tab === '3d' && <p className="mt-2 text-sm text-muted">{tr('টেনে ঘোরান, স্ক্রল করে কাছে-দূরে নিন।', 'Drag to turn, scroll to zoom.')}</p>}
            {tab === 'section' && <ViewSvg view={views.section} lang={lang} height={Math.max(height, 480)} label={pick(lang, views.section.title)} />}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn" disabled={busy} onClick={() => { void save('pdf'); }} data-testid="view-pdf"><Download size={16} aria-hidden />{tr('পিডিএফ', 'PDF')}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => { void save('dxf'); }} data-testid="view-dxf"><Download size={16} aria-hidden />{tr('ক্যাড ফাইল (ইংরেজিতে)', 'CAD file (DXF)')}</button>
            <span className="text-sm text-muted">{tr('শুধু এস্টিমেটের জন্য, নির্মাণের জন্য নয়।', 'For estimate only, not for construction.')}</span>
          </div>
        </>
      )}
      {editing && <RulesDialog rules={rules} onClose={() => setEditing(false)} onSave={async (key, value) => {
        const ok = await run(() => backend.rpc('set_design_table', { p_key: key, p_rows: value }), tr('নিয়ম সেভ হয়েছে', 'Rules saved'));
        if (ok) refresh();
        return ok;
      }} />}
    </section>
  );
}

const KIND_NAMES: Record<string, [string, string]> = {
  bedroom: ['শোবার ঘর', 'Bedroom'], living: ['বসার ঘর', 'Living room'], kitchen: ['রান্নাঘর', 'Kitchen'], washroom: ['বাথরুম', 'Washroom'],
  balcony: ['বারান্দা', 'Balcony'], stair: ['সিঁড়ি', 'Stair'], corridor: ['করিডোর', 'Corridor'],
};

/** The admin's tables: the setbacks by plot size, and the smallest rooms. */
function RulesDialog({ rules, onClose, onSave }: { rules: DesignRules; onClose: () => void; onSave: (key: 'setbacks' | 'roomMinimums', rows: unknown[]) => Promise<boolean> }) {
  const { tr, lang } = useApp();
  const [setbacks, setSetbacks] = useState<SetbackRow[]>(rules.setbacks.map((r) => ({ ...r })));
  const [mins, setMins] = useState<RoomMinRow[]>(rules.roomMinimums.map((r) => ({ ...r })));
  const numberInput = (value: number, change: (v: number) => void, label: string) => (
    <input type="number" step="0.05" min={0} className="input w-24" aria-label={label} value={Number.isFinite(value) ? value : ''} onChange={(e) => change(Number(e.target.value))} />
  );
  return (
    <Dialog title={tr('নকশার নিয়ম', 'Drawing rules')} onClose={onClose}>
      <Notice tone="warn">{tr('এই মানগুলো সাধারণ নিয়ম থেকে নেওয়া; স্থপতির সাথে যাচাই করে বদলান। এগুলো শুধু ছবি আর সতর্কবার্তা বদলায়, খরচ নয়।', 'These values are from the usual rules; change them after checking with an architect. They change only the drawings and warnings, not the cost.')}</Notice>
      <h3 className="mt-4 font-semibold">{tr('জমির চারপাশে ছাড়ার জায়গা (মিটার)', 'Setbacks (metres)')}</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="text-sm">
          <thead><tr className="text-left text-muted"><th className="pe-2">{tr('জমি, কাঠা পর্যন্ত', 'Plot up to (katha)')}</th><th className="pe-2">{tr('সামনে', 'Front')}</th><th className="pe-2">{tr('পেছনে', 'Rear')}</th><th>{tr('পাশে', 'Sides')}</th></tr></thead>
          <tbody>
            {setbacks.map((r, k) => {
              const set = (patch: Partial<SetbackRow>) => setSetbacks((all) => all.map((x, j) => (j === k ? { ...x, ...patch } : x)));
              return (
                <tr key={k}>
                  <td className="pe-2 py-1">{r.maxKatha >= 100000 ? tr('এর বেশি', 'Larger') : numberInput(r.maxKatha, (v) => set({ maxKatha: v }), tr('কাঠা', 'Katha'))}</td>
                  <td className="pe-2 py-1">{numberInput(r.frontM, (v) => set({ frontM: v }), tr('সামনে', 'Front'))}</td>
                  <td className="pe-2 py-1">{numberInput(r.rearM, (v) => set({ rearM: v }), tr('পেছনে', 'Rear'))}</td>
                  <td className="py-1">{numberInput(r.sideM, (v) => set({ sideM: v }), tr('পাশে', 'Sides'))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn mt-2" onClick={() => { void onSave('setbacks', setbacks); }}>{tr('ছাড়ের মাপ সেভ করুন', 'Save the setbacks')}</button>
      <h3 className="mt-5 font-semibold">{tr('ঘরের সবচেয়ে ছোট মাপ', 'Smallest room sizes')}</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="text-sm">
          <thead><tr className="text-left text-muted"><th className="pe-2">{tr('ঘর', 'Room')}</th><th className="pe-2">{tr('আয়তন (বর্গমিটার)', 'Area (m²)')}</th><th>{tr('চওড়া (মিটার)', 'Width (m)')}</th></tr></thead>
          <tbody>
            {mins.map((r, k) => {
              const set = (patch: Partial<RoomMinRow>) => setMins((all) => all.map((x, j) => (j === k ? { ...x, ...patch } : x)));
              return (
                <tr key={r.kind}>
                  <td className="pe-2 py-1">{pick(lang, KIND_NAMES[r.kind] ?? [r.kind, r.kind])}</td>
                  <td className="pe-2 py-1">{numberInput(r.areaM2, (v) => set({ areaM2: v }), tr('আয়তন', 'Area'))}</td>
                  <td className="py-1">{numberInput(r.widthM, (v) => set({ widthM: v }), tr('চওড়া', 'Width'))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => { void onSave('roomMinimums', mins); }}>{tr('ঘরের মাপ সেভ করুন', 'Save the room sizes')}</button>
        <button type="button" className="btn-ghost" onClick={() => { setSetbacks(DEFAULT_RULES.setbacks.map((r) => ({ ...r }))); setMins(DEFAULT_RULES.roomMinimums.map((r) => ({ ...r }))); }}>{tr('শুরুর মানে ফিরুন', 'Back to the starting values')}</button>
      </div>
    </Dialog>
  );
}
