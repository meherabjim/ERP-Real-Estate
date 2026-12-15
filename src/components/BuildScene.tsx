/**
 * The moving picture behind the user dashboard's top banner: rods, cement bags and brick chips fly in from
 * both sides and a building rises floor by floor (rods, then concrete, then brick walls). When it is done the
 * lights come on, it rests for a moment and starts again. One round is about 14 seconds.
 * It is drawn in code, so there is no video file to load. With "reduce motion" on, the finished building is shown.
 */
import { useEffect, useId, useRef, useState, type RefObject } from 'react';

const ROUND = 14; // seconds
const FLOORS = 8;
const GROUND = 372;
const FLOOR_H = 36;
const LEFT = 680; // the building's left edge (viewBox units)
const WIDTH = 190;
const FIRST = 0.8; // when the first floor starts
const PER_FLOOR = 1.1; // seconds for rods, concrete and walls of one floor
const DONE = FIRST + FLOORS * PER_FLOOR; // about 9.6 s
const LIGHTS = DONE + 0.6;
const FADE = ROUND - 0.8;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** 0 to 1 while t moves from a to b. */
const step = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (x: number) => 1 - (1 - x) ** 3;

/** Seconds into the current round. It pauses while the picture is scrolled out of sight. */
function useRoundTime(box: RefObject<Element | null>) {
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(still ? LIGHTS + 1 : 0);
  useEffect(() => {
    if (still) return undefined;
    let frame = 0;
    let last = 0;
    let shown = 0; // seconds played so far
    let running = false;
    const tick = (now: number) => {
      // About 30 frames a second is smooth enough and keeps the page light.
      if (last && now - last < 33) { frame = requestAnimationFrame(tick); return; }
      if (last) shown += Math.min(now - last, 100) / 1000; // a long gap (a hidden tab) does not jump ahead
      last = now;
      setT(shown % ROUND);
      frame = requestAnimationFrame(tick);
    };
    const play = (on: boolean) => {
      if (on === running) return;
      running = on;
      if (on) { last = 0; frame = requestAnimationFrame(tick); } else cancelAnimationFrame(frame);
    };
    const seen = typeof IntersectionObserver === 'undefined' || !box.current ? null : new IntersectionObserver(([e]) => play(e.isIntersecting));
    if (seen) seen.observe(box.current!); else play(true);
    return () => { seen?.disconnect(); cancelAnimationFrame(frame); };
  }, [still, box]);
  return t;
}

/** A point on a curve from a to b that rises through the control point c. */
function arc(p: number, a: [number, number], c: [number, number], b: [number, number]): [number, number] {
  const q = 1 - p;
  return [q * q * a[0] + 2 * q * p * c[0] + p * p * b[0], q * q * a[1] + 2 * q * p * c[1] + p * p * b[1]];
}

/** One load of material: a bundle of rods, a cement bag or a heap of brick chips. */
function Load({ kind }: { kind: number }) {
  if (kind === 0) {
    return (
      <g stroke="#aeb9c7" strokeWidth="3" strokeLinecap="round">
        <line x1="-34" y1="-4" x2="34" y2="-10" /><line x1="-34" y1="1" x2="34" y2="-5" /><line x1="-34" y1="6" x2="34" y2="0" />
        <line x1="-10" y1="-12" x2="-8" y2="10" stroke="#ea7a3b" strokeWidth="2.5" />
      </g>
    );
  }
  if (kind === 1) {
    return (
      <g>
        <rect x="-16" y="-11" width="32" height="22" rx="5" fill="#e9e3d6" />
        <rect x="-16" y="-2" width="32" height="5" fill="#9aa7b6" />
      </g>
    );
  }
  return (
    <g fill="#a8896a">
      <polygon points="-12,4 -6,-4 0,3" /><polygon points="-2,5 4,-5 10,4" fill="#8d7059" /><polygon points="6,7 12,-1 16,7" />
      <polygon points="-16,8 -11,1 -6,8" fill="#8d7059" /><polygon points="-4,-3 1,-10 5,-2" />
    </g>
  );
}

/**
 * `view` picks the part of the scene to show (an SVG viewBox) and `align` how it fills the box,
 * so a full-screen page can show the building where it wants it.
 */
export function BuildScene({ className = '', view = '0 0 1600 400', align = 'xMidYMax slice' }: { className?: string; view?: string; align?: string }) {
  const box = useRef<SVGSVGElement>(null);
  const t = useRoundTime(box);
  const id = `scene${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fade = 1 - step(t, FADE, ROUND);
  const lit = step(t, LIGHTS, LIGHTS + 1.2);
  const floorsUp = Math.min(FLOORS, Math.max(0, (t - FIRST) / PER_FLOOR));
  const top = GROUND - 10 - floorsUp * FLOOR_H; // where the crane's hook works

  // Many loads at once: they keep arriving from both sides while the floors go up.
  const loads = Array.from({ length: 18 }, (_, k) => {
    const left = k % 2 === 0;
    const p = ((t / 1.7) + k / 9) % 1;
    const from: [number, number] = left ? [-60, 300 - (k % 5) * 30] : [1660, 280 - (k % 4) * 35];
    const to: [number, number] = [LEFT + WIDTH / 2 + ((k % 5) - 2) * 26, Math.max(top + 6, GROUND - 14)];
    const via: [number, number] = [left ? 380 + (k % 3) * 60 : 1180 - (k % 3) * 60, 40 + (k % 4) * 30];
    const [x, y] = arc(ease(p), from, via, to);
    const show = (t < DONE - 0.3 ? 1 : 0) * Math.min(1, p * 6, (1 - p) * 5);
    const turn = (left ? 1 : -1) * (20 - 40 * p) + (k % 3) * 12;
    return { k, x, y, show, turn, kind: k % 3, scale: 0.9 + (k % 3) * 0.15 };
  });

  return (
    <svg ref={box} viewBox={view} preserveAspectRatio={align} className={className} aria-hidden>
      {/* The ground and a few far-off buildings. */}
      <g fill="#ffffff" opacity="0.07">
        <rect x="120" y="250" width="70" height="122" /><rect x="205" y="215" width="55" height="157" /><rect x="1240" y="235" width="80" height="137" />
        <rect x="1335" y="200" width="60" height="172" /><rect x="1410" y="262" width="90" height="110" />
      </g>
      <rect x="0" y={GROUND} width="1600" height="40" fill="#ffffff" opacity="0.08" />
      <line x1="0" y1={GROUND} x2="1600" y2={GROUND} stroke="#ffffff" strokeOpacity="0.25" strokeWidth="2" />

      <g opacity={fade}>
        {/* The foundation. */}
        <rect x={LEFT - 14} y={GROUND - 8} width={(WIDTH + 28) * ease(step(t, 0, FIRST))} height="10" rx="2" fill="#cfd6df" />

        {Array.from({ length: FLOORS }, (_, i) => {
          const s = FIRST + i * PER_FLOOR;
          const rods = ease(step(t, s, s + 0.35));
          const concrete = ease(step(t, s + 0.3, s + 0.65));
          const walls = ease(step(t, s + 0.6, s + PER_FLOOR));
          const y = GROUND - 8 - (i + 1) * FLOOR_H;
          if (t < s) return null;
          return (
            <g key={i}>
              {/* Rods first: thin bars that grow upwards at every column. */}
              {[0, 1, 2, 3, 4].map((c) => {
                const x = LEFT + 6 + c * ((WIDTH - 12) / 4);
                return <line key={c} x1={x} y1={y + FLOOR_H} x2={x} y2={y + FLOOR_H - (FLOOR_H + 8) * rods} stroke="#aeb9c7" strokeWidth="2" opacity={1 - concrete * 0.8} />;
              })}
              {/* Then concrete: the columns and the slab on top. */}
              <g opacity={concrete}>
                {[0, 1, 2, 3, 4].map((c) => <rect key={c} x={LEFT + 1 + c * ((WIDTH - 12) / 4)} y={y + 4} width="10" height={FLOOR_H - 4} fill="#dfe4ea" />)}
                <rect x={LEFT - 6} y={y} width={WIDTH + 12} height="6" fill="#eef1f5" />
              </g>
              {/* Then the brick walls, laid from left to right, with the windows left open. */}
              <clipPath id={`${id}wall-${i}`}><rect x={LEFT} y={y} width={WIDTH * walls} height={FLOOR_H} /></clipPath>
              <g clipPath={`url(#${id}wall-${i})`}>
                <rect x={LEFT + 11} y={y + 6} width={WIDTH - 22} height={FLOOR_H - 6} fill="#b5653b" opacity="0.9" />
                {[0, 1, 2, 3].map((w) => (
                  <rect key={w} x={LEFT + 22 + w * 42} y={y + 13} width="24" height="16" rx="1.5"
                    fill={lit * ((i * 7 + w * 3) % 5 < 4 ? 1 : 0.25) > 0.5 ? '#ffd27a' : '#24324a'} />
                ))}
              </g>
            </g>
          );
        })}

        {/* The roof edge once the last floor is done. */}
        <rect x={LEFT - 6} y={GROUND - 8 - FLOORS * FLOOR_H - 10} width={(WIDTH + 12) * ease(step(t, DONE, DONE + 0.5))} height="10" fill="#eef1f5" />

        {/* The tower crane: its hook follows the floor being built. */}
        <g stroke="#ea7a3b" strokeWidth="4" fill="none" opacity={1 - lit * 0.6}>
          <line x1="940" y1={GROUND} x2="940" y2="40" />
          <line x1="925" y1={GROUND} x2="925" y2="40" />
          {Array.from({ length: 11 }, (_, n) => <line key={n} x1="925" y1={GROUND - n * 30} x2="940" y2={GROUND - (n + 1) * 30} strokeWidth="2" />)}
          <line x1="640" y1="44" x2="1010" y2="44" />
          <line x1="932" y1="20" x2="660" y2="44" strokeWidth="2" /><line x1="932" y1="20" x2="1010" y2="44" strokeWidth="2" />
        </g>
        <line x1={LEFT + WIDTH / 2} y1="44" x2={LEFT + WIDTH / 2} y2={top - 20} stroke="#cfd6df" strokeWidth="1.5" opacity={1 - lit} />
        <g transform={`translate(${LEFT + WIDTH / 2} ${top - 14})`} opacity={1 - lit}><Load kind={0} /></g>

        {/* The loads flying in. */}
        {loads.map((l) => (
          <g key={l.k} transform={`translate(${l.x} ${l.y}) rotate(${l.turn}) scale(${l.scale})`} opacity={l.show}><Load kind={l.kind} /></g>
        ))}
      </g>
    </svg>
  );
}
