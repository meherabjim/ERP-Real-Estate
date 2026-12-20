/**
 * One building view (estimator/view) on the screen: drawn in screen pixels at the panel's width, so lines and text
 * keep their size at any width; with the scale bar, the north arrow, the legend and the notes. The PDF draws the
 * same shapes (render.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { fit, scaleBarFeet, shapes } from '../../estimator/view/render';
import { num, pick, TONE, type Lang, type View } from '../../estimator/view/scene';

export function ViewSvg({ view, lang, height, label }: { view: View; lang: Lang; height: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const frame = fit(view.bounds, width, height, 20);
  const all = shapes(view, frame);
  // A scale bar of a round length about 90 px long; the north arrow top right.
  const barFt = scaleBarFeet(90 / frame.k);
  const barPx = barFt * 0.3048 * frame.k;
  const nx = width - 30; const ny = 34;
  const north = view.north;
  return (
    <div>
      <div ref={box} className="w-full">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block bg-white text-black" data-view={view.id}>
          {all.map((s, k) => {
            if (s.t === 'path') {
              const d = s.pts.map((p, j) => `${j ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('') + (s.closed ? 'Z' : '');
              return <path key={k} d={d} fill={s.closed ? s.fill : 'none'} stroke={s.w > 0 ? s.stroke : 'none'} strokeWidth={s.w} strokeDasharray={s.dash ? `${Math.max(3, s.w * 3)} ${Math.max(2, s.w * 2)}` : undefined} strokeLinecap="butt" data-tone={s.tone} />;
            }
            if (s.t === 'circle') return <circle key={k} cx={s.c.x} cy={s.c.y} r={s.r} fill={s.fill} stroke={s.stroke} strokeWidth={s.w} data-tone={s.tone} />;
            return (
              <text key={k} x={s.at.x} y={s.at.y} fontSize={s.size} fontWeight={s.bold ? 700 : 400} textAnchor={s.anchor} fill={s.color}
                stroke="#ffffff" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke" transform={s.rotate ? `rotate(${s.rotate.toFixed(2)} ${s.at.x} ${s.at.y})` : undefined}
                style={{ fontFamily: 'var(--font-sans)' }} data-tone={s.tone}>{s.text}</text>
            );
          })}
          {north !== null && (
            <g data-testid="north" transform={`rotate(${(north * 180) / Math.PI} ${nx} ${ny})`}>
              <circle cx={nx} cy={ny} r={14} fill="white" stroke="#111827" strokeWidth={1} />
              <path d={`M${nx},${ny - 18} L${nx + 7},${ny + 8} L${nx},${ny + 3} L${nx - 7},${ny + 8} Z`} fill="#111827" />
              <text x={nx} y={ny - 21} fontSize={12} fontWeight={700} textAnchor="middle" fill="#111827" style={{ fontFamily: 'var(--font-sans)' }}>{lang === 'bn' ? 'উত্তর' : 'N'}</text>
            </g>
          )}
          <g data-testid="scale-bar" transform={`translate(16 ${height - 18})`}>
            {[0, 1, 2, 3].map((s) => <rect key={s} x={(s * barPx) / 4} y={0} width={barPx / 4} height={5} fill={s % 2 ? '#ffffff' : '#111827'} stroke="#111827" strokeWidth={0.75} />)}
            <text x={0} y={-4} fontSize={11} textAnchor="middle" fill="#111827">{num(lang, 0)}</text>
            <text x={barPx} y={-4} fontSize={11} textAnchor="middle" fill="#111827" style={{ fontFamily: 'var(--font-sans)' }}>{`${num(lang, barFt)} ${lang === 'bn' ? 'ফুট' : 'ft'}`}</text>
          </g>
        </svg>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={lang === 'bn' ? 'চিহ্নের মানে' : 'Legend'}>
        {view.legend.map((l) => {
          const t = TONE[l.tone];
          return (
            <li key={l.tone} className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-5 rounded-sm border" style={{ background: t.fill === 'none' ? 'transparent' : t.fill, borderColor: t.stroke === 'none' ? t.fill : t.stroke, borderWidth: Math.max(1, t.w) }} />
              {pick(lang, l.label)}
            </li>
          );
        })}
      </ul>
      {view.notes.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm">
          {view.notes.map((n, k) => <li key={k} className={n.warn ? 'font-semibold text-bad' : 'text-muted'} data-warn={n.warn ? 'yes' : undefined}>{pick(lang, n.text)}</li>)}
        </ul>
      )}
    </div>
  );
}
