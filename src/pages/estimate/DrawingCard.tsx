/**
 * The estimate's 2D drawings on the page (full round, phase 4): the typical floor plan and the site plan, with the PDF
 * and the DXF file of the same drawings. Preliminary, from the estimate; not for construction.
 */
import { useMemo, useState } from 'react';
import { Download, PencilRuler } from 'lucide-react';
import { useApp } from '../../context/App';
import { Card } from '../../components/ui';
import { DrawingSvg } from '../../components/DrawingSvg';
import { buildPlan, buildSitePlan } from '../../estimator/drawing';
import type { BuildingModel } from '../../estimator/buildingModel';
import type { Inputs, Result } from '../../estimator/calc';
import { today } from '../../lib/format';

export function DrawingCard({ inputs, result, model, title }: { inputs: Inputs; result: Result; model: BuildingModel; title: string }) {
  const { tr, lang } = useApp();
  const [which, setWhich] = useState<'plan' | 'site'>('plan');
  const labels = { lang, project: title, date: today() };
  const sheet = useMemo(() => (which === 'plan' ? buildPlan(inputs, result, labels) : buildSitePlan(inputs, model, labels)),
    [which, inputs, result, model, lang, title]);
  async function save(kind: 'pdf' | 'dxf') {
    // The files are in English: the PDF's built-in font has no Bangla letters.
    const en = { lang: 'en' as const, project: title, date: today() };
    const both = [buildPlan(inputs, result, en), buildSitePlan(inputs, model, en)];
    const out = await import('../../estimator/drawingOut');
    const data = kind === 'pdf' ? await out.drawingPdf(both) : await out.drawingDxf(both);
    const blob = new Blob([data as BlobPart], { type: kind === 'pdf' ? 'application/pdf' : 'application/dxf' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'estimate'} drawings.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <Card icon={PencilRuler} title={tr('২ডি নকশা', '2D drawings')} subtitle={tr('প্রাথমিক, নির্মাণের জন্য নয়', 'Preliminary, not for construction')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="tablist" className="inline-flex rounded-lg bg-sunken p-1">
          {(['plan', 'site'] as const).map((w) => (
            <button key={w} type="button" role="tab" aria-selected={which === w} className={`rounded-md px-3 py-1 text-sm ${which === w ? 'bg-surface font-semibold shadow-sm' : ''}`} onClick={() => setWhich(w)}>
              {w === 'plan' ? tr('তলার নকশা (১:১০০)', 'Floor plan (1:100)') : tr('সাইট প্ল্যান (১:২০০)', 'Site plan (1:200)')}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => { void save('pdf'); }}><Download size={16} aria-hidden />{tr('পিডিএফ (ইংরেজিতে)', 'PDF')}</button>
        <button type="button" className="btn" onClick={() => { void save('dxf'); }}><Download size={16} aria-hidden />{tr('ক্যাড ফাইল (ইংরেজিতে)', 'CAD file (DXF)')}</button>
      </div>
      {sheet.scale !== (which === 'plan' ? 100 : 200) && <p className="mb-2 text-sm text-muted">{tr(`এ৩ পাতায় ধরাতে স্কেল ১:${sheet.scale}।`, `Drawn at 1:${sheet.scale} to fit an A3 sheet.`)}</p>}
      <div className="overflow-x-auto rounded-lg border border-line" data-testid="drawing"><DrawingSvg sheet={sheet} label={sheet.title} /></div>
    </Card>
  );
}
