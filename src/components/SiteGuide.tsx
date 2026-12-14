import { HardHat } from 'lucide-react';
/** The engineer's guide for the site: soil, piles, caps, columns, beams and slab, with every bar and ring spacing. */
import { useApp } from '../context/App';
import type { Inputs, Result } from '../estimator/calc';
import { siteGuide, type SoilFacts } from '../estimator/siteGuide';
import { Card } from './ui';

export function SiteGuideList({ inputs, result, perPileKn, fromReport, soil, print = false }: {
  inputs: Inputs; result: Result; perPileKn: number | null; fromReport: boolean; soil: SoilFacts | null; print?: boolean;
}) {
  const { lang } = useApp();
  const parts = siteGuide(inputs, result, perPileKn, fromReport, soil);
  const k = lang === 'bn' ? 0 : 1;
  return (
    <div className={print ? 'columns-2 gap-x-5' : 'columns-1 gap-x-8 md:columns-2'}>
      {parts.map((p) => (
        <div key={p.id} className={print ? 'mb-2 break-inside-avoid' : 'mb-5 break-inside-avoid'}>
          <h3 className={print ? 'font-semibold text-night' : 'mb-1 font-semibold'}>{p.title[k]}</h3>
          <ul className={`list-disc space-y-1 ps-5 ${print ? '' : 'text-sm'}`}>
            {p.lines.map((l) => <li key={l[1]}>{l[k]}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

export default function SiteGuide(props: Parameters<typeof SiteGuideList>[0]) {
  const { tr } = useApp();
  return (
    <Card icon={HardHat} title={tr('মিস্ত্রির জন্য নির্দেশনা', 'Guide for the site')} subtitle={tr('মাটির রিপোর্ট ও তলার সংখ্যা থেকে নিজে হিসাব করা', 'Worked out from the soil report and the number of floors')}>
      <SiteGuideList {...props} />
    </Card>
  );
}
