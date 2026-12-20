/** A drawing sheet (estimator/drawing.ts) on the screen as SVG, in millimetres on A3, the same list the PDF draws. */
import type { Sheet } from '../estimator/drawing';

export function DrawingSvg({ sheet, label }: { sheet: Sheet; label: string }) {
  const dash = (d?: string) => (d === 'dashdot' ? '6 2 1 2' : d === 'dash' ? '4 2' : undefined);
  return (
    <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`} className="h-auto w-full bg-white text-black" role="img" aria-label={label}
      data-columns={sheet.counts.columns} data-stairs={sheet.counts.stairs} data-flats={sheet.counts.flats}>
      {sheet.items.map((it, k) => {
        if (it.kind === 'line') return <line key={k} x1={it.a.x} y1={it.a.y} x2={it.b.x} y2={it.b.y} stroke="currentColor" strokeWidth={it.weight} strokeDasharray={dash(it.dash)} />;
        if (it.kind === 'poly') {
          const points = it.points.map((p) => `${p.x},${p.y}`).join(' ');
          const fill = it.fill === 'solid' ? 'currentColor' : it.fill === 'grey' ? '#c8c8c8' : it.fill === 'white' ? 'white' : 'none';
          return it.closed
            ? <polygon key={k} points={points} fill={fill} stroke="currentColor" strokeWidth={it.weight} data-layer={it.layer} />
            : <polyline key={k} points={points} fill="none" stroke="currentColor" strokeWidth={it.weight} />;
        }
        if (it.kind === 'circle') return <circle key={k} cx={it.c.x} cy={it.c.y} r={it.r} fill="white" stroke="currentColor" strokeWidth={it.weight} />;
        return <text key={k} x={it.at.x} y={it.at.y} fontSize={it.size} textAnchor={it.anchor ?? 'start'} fontWeight={it.bold ? 700 : 400} fill="currentColor">{it.text}</text>;
      })}
    </svg>
  );
}
