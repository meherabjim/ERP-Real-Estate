/**
 * The building model on the estimate page (full round, phase 3): each value with where it came from, the conflicts
 * between sources, and an architect's DXF plan to read. The drawing is read in the browser and kept only while the
 * page is open; it does not change the estimate's numbers.
 */
import { FileUp, Ruler } from 'lucide-react';
import { useApp } from '../../context/App';
import { Card } from '../../components/ui';
import { conflictText, SOURCE_NAMES, type BuildingModel, type Source } from '../../estimator/buildingModel';
import type { DrawingReading } from '../../estimator/dxf';
import { formatNumber } from '../../lib/format';

export function ModelCard({ model, drawing, onDrawing }: { model: BuildingModel; drawing: DrawingReading | null; onDrawing: (d: DrawingReading | null) => void }) {
  const { tr, lang } = useApp();
  const n = (x: number, d = 0) => formatNumber(Math.round(x * 10 ** d) / 10 ** d);
  const chip = (s: Source) => <span className="rounded-full bg-sunken px-2 py-0.5 text-xs text-muted" data-source={s}>{SOURCE_NAMES[s][lang]}</span>;
  const p = model.plot;
  const rows: [string, string, Source | null][] = [
    [tr('জমির আয়তন', 'Plot area'), p.areaSqft ? tr(`${n(p.areaSqft.value)} বর্গফুট`, `${n(p.areaSqft.value)} sq ft`) : tr('দেওয়া হয়নি', 'Not entered'), p.areaSqft?.source ?? null],
    [tr('জমির দৈর্ঘ্য × প্রস্থ', 'Plot length × width'), p.lengthFt && p.widthFt ? tr(`${n(p.lengthFt.value, 1)} × ${n(p.widthFt.value, 1)} ফুট`, `${n(p.lengthFt.value, 1)} × ${n(p.widthFt.value, 1)} ft`) : '—',
      p.lengthFt?.source ?? null],
    [tr('তলা', 'Floors'), n(model.floors.value), model.floors.source],
    [tr('প্রতি তলায় ফ্ল্যাট', 'Flats per floor'), n(model.flatsPerFloor.value), model.flatsPerFloor.source],
    [tr('তলার আয়তন', 'Floor area'), tr(`${n(model.floorAreaSqft.value)} বর্গফুট`, `${n(model.floorAreaSqft.value)} sq ft`), model.floorAreaSqft.source],
    [tr('প্রতি তলায় দেয়াল', 'Walls on each floor'), tr(`${n(model.wallLengthM.value)} মিটার`, `${n(model.wallLengthM.value)} m`), model.wallLengthM.source],
    [tr('কলাম', 'Columns'), tr(`${model.columns.count}টি (${model.columns.x} × ${model.columns.y})`, `${model.columns.count} (${model.columns.x} × ${model.columns.y})`), 'default'],
    [tr('সিঁড়ি', 'Stairs'), n(model.stairs.value), model.stairs.source],
    [tr('লিফট', 'Lift'), model.lift.value ? tr('আছে', 'Yes') : tr('নেই', 'No'), model.lift.source],
    [tr('মাটির ভারবহন ক্ষমতা', 'Soil bearing capacity'), tr(`${n(model.bearingKnM2.value)} কিলোনিউটন/বর্গমিটার`, `${n(model.bearingKnM2.value)} kN/m²`), model.bearingKnM2.source],
  ];
  async function choose(file: File | undefined) {
    if (!file) { onDrawing(null); return; }
    const { readDrawing } = await import('../../estimator/dxf');
    onDrawing(readDrawing(await file.text()));
  }
  return (
    <Card icon={Ruler} title={tr('ভবনের মডেল', 'Building model')} subtitle={tr('প্রতিটি মান কোথা থেকে এসেছে', 'Where each value comes from')}>
      <table className="table w-full text-sm" data-testid="building-model">
        <tbody>{rows.map(([name, value, source]) => <tr key={name}><td>{name}</td><td className="num">{value}</td><td className="text-end">{source && chip(source)}</td></tr>)}</tbody>
      </table>
      {p.shape === 'assumedRectangle' && <p className="mt-2 text-xs text-muted">{tr('জমির দৈর্ঘ্য ও প্রস্থ দেওয়া নেই, তাই আয়তন থেকে একটি আয়তক্ষেত্র ধরে নেওয়া হয়েছে (দৈর্ঘ্য প্রস্থের 1.3 গুণ)।', 'The plot’s length and width are not given, so a rectangle is assumed from its area (1.3 times as long as wide).')}</p>}
      {p.needsConfirmation && <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-medium" data-testid="plot-confirm">{tr('মাটির রিপোর্টের নকশা থেকে পড়া জমির মাপ নিশ্চিত করা দরকার।', 'The plot read from the soil report’s sketch needs confirmation.')}</p>}
      {model.conflicts.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-bad" data-testid="model-conflicts">
          {model.conflicts.map((c) => <li key={`${c.field}-${c.other.source}`}>{conflictText(c, lang)}</li>)}
        </ul>
      )}
      <label className="btn mt-3 inline-flex cursor-pointer items-center gap-2">
        <FileUp size={16} aria-hidden />{tr('স্থপতির নকশার ফাইল পড়ুন', 'Read an architect’s plan file (DXF)')}
        <input type="file" accept=".dxf" className="sr-only" onChange={(e) => { void choose(e.target.files?.[0]); }} />
      </label>
      {drawing && (
        <div className="mt-2 text-sm" data-testid="drawing-reading">
          {drawing.ok
            ? <p>{tr(`নকশা থেকে: ${drawing.walls.length}টি দেয়াল, মোট ${n(drawing.wallLengthM, 1)} মিটার; ${drawing.rooms.length}টি ঘর; তলা ${n(drawing.floorAreaM2, 1)} বর্গমিটার।`, `From the plan: ${drawing.walls.length} walls, ${n(drawing.wallLengthM, 1)} m in all; ${drawing.rooms.length} rooms; floor ${n(drawing.floorAreaM2, 1)} m².`)}</p>
            : <p className="text-bad">{tr('নকশা থেকে কিছু নেওয়া যায়নি।', 'Nothing could be taken from the plan.')}</p>}
          {drawing.reasons.map((r) => <p key={r.en} className="text-muted">{r[lang]}</p>)}
        </div>
      )}
    </Card>
  );
}
