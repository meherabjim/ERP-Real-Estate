/**
 * The building in 3D (design round, 2026-12-20, phase 2c), with three.js through @react-three/fiber (both MIT):
 * the exact floors at the floor height, a parking ground floor open on its columns, a line at every slab, the
 * parapet, the stair and lift head on the roof, the plan's windows and balconies on every floor. Drag to turn,
 * scroll to zoom. When the floors change the building grows or shrinks floor by floor. Loaded only when the 3D tab
 * is opened.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Group } from 'three';
import type { PlanOption } from '../../estimator/view/plan';

export interface Building3DProps {
  option: PlanOption;
  floors: number;
  floorH: number;
  parking: boolean;
  columns: { x: number[]; y: number[]; size: number };
  /** The canvas, once drawn, for the PDF's picture. */
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  label: string;
}

const SLAB = 0.15;
const PARAPET = 1.0;
const HEAD = 3.0;
const COLOR = { wall: '#f3f4f6', slab: '#9ca3af', glass: '#1e3a8a', core: '#d1d5db', column: '#6b7280', ground: '#e7e5e4', road: '#9ca3af', balcony: '#a3e635', parking: '#fef9c3' };

function Controls({ target, distance }: { target: [number, number, number]; distance: number }) {
  const { camera, gl } = useThree();
  useEffect(() => {
    camera.position.set(target[0] + distance * 0.75, target[1] + distance * 0.45, target[2] + distance * 0.9);
    camera.lookAt(...target);
    const c = new OrbitControls(camera, gl.domElement);
    c.target.set(...target);
    c.enableDamping = true;
    c.maxPolarAngle = Math.PI / 2 - 0.02;
    c.minDistance = 5;
    c.maxDistance = distance * 4;
    c.update();
    let raf = 0;
    const tick = () => { c.update(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); c.dispose(); };
    // The view is set once per building size; turning it afterwards is the user's.
  }, [camera, gl, target[1], distance]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** One floor: the walls (or open columns), its windows and balconies, the slab above it. */
function Floor({ option, k, h, open, columns }: { option: PlanOption; k: number; h: number; open: boolean; columns: Building3DProps['columns'] }) {
  const { lengthM: L, widthM: D } = option.footprint;
  const y0 = k * h;
  const X = (x: number) => x - L / 2; const Z = (y: number) => y - D / 2;
  const wallH = h - SLAB;
  return (
    <group>
      {open ? (
        <>
          {columns.x.flatMap((x) => columns.y.map((y) => (
            <mesh key={`${x}-${y}`} position={[X(x), y0 + wallH / 2, Z(y)]}><boxGeometry args={[columns.size, wallH, columns.size]} /><meshStandardMaterial color={COLOR.column} /></mesh>
          )))}
          {option.core && (
            <mesh position={[X(option.core.x + option.core.w / 2), y0 + wallH / 2, Z(D / 2)]}><boxGeometry args={[option.core.w, wallH, Math.min(D, 6)]} /><meshStandardMaterial color={COLOR.core} /></mesh>
          )}
          <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[L, D]} /><meshStandardMaterial color={COLOR.parking} /></mesh>
        </>
      ) : (
        <>
          <mesh position={[0, y0 + wallH / 2, 0]}><boxGeometry args={[L, wallH, D]} /><meshStandardMaterial color={COLOR.wall} /></mesh>
          {option.windows.map((w, j) => {
            const along = Math.abs(w.a.y - w.b.y) < 1e-6;
            const len = along ? Math.abs(w.b.x - w.a.x) : Math.abs(w.b.y - w.a.y);
            const cx = (w.a.x + w.b.x) / 2; const cy = (w.a.y + w.b.y) / 2;
            const sill = w.height > 1 ? 0.9 : 1.6;
            const face = along ? (cy < 0.01 ? -1 : 1) : (cx < 0.01 ? -1 : 1);
            const pos: [number, number, number] = along ? [X(cx), y0 + sill + w.height / 2, Z(cy) + face * 0.03] : [X(cx) + face * 0.03, y0 + sill + w.height / 2, Z(cy)];
            return <mesh key={j} position={pos}><boxGeometry args={along ? [len, w.height, 0.06] : [0.06, w.height, len]} /><meshStandardMaterial color={COLOR.glass} metalness={0.2} roughness={0.3} /></mesh>;
          })}
          {option.balconies.map((b, j) => (
            <group key={j}>
              <mesh position={[X(b.x + b.w / 2), y0 + 0.05, Z(b.y + b.h / 2)]}><boxGeometry args={[b.w, 0.1, b.h]} /><meshStandardMaterial color={COLOR.slab} /></mesh>
              <mesh position={[X(b.x + b.w / 2), y0 + 0.55, Z(b.y < 0 ? b.y : b.y + b.h)]}><boxGeometry args={[b.w, 1.0, 0.05]} /><meshStandardMaterial color={COLOR.balcony} transparent opacity={0.6} /></mesh>
            </group>
          ))}
        </>
      )}
      <mesh position={[0, y0 + h - SLAB / 2, 0]}><boxGeometry args={[L + 0.2, SLAB, D + 0.2]} /><meshStandardMaterial color={COLOR.slab} /></mesh>
    </group>
  );
}

function Building({ option, floors, floorH, parking, columns }: Building3DProps) {
  const { lengthM: L, widthM: D } = option.footprint;
  const groups = useRef<(Group | null)[]>([]);
  const roof = useRef<Group>(null);
  const shown = useRef(floors);
  // Floors appear or go one after another, about 8 floors a second.
  useFrame((_, dt) => {
    const step = Math.min(1, dt * 8);
    shown.current = shown.current < floors ? Math.min(floors, shown.current + step) : Math.max(floors, shown.current - step);
    groups.current.forEach((g, k) => { if (g) g.visible = k < Math.ceil(shown.current - 1e-6); });
    if (roof.current) roof.current.position.y = Math.ceil(shown.current - 1e-6) * floorH;
  });
  const list = useMemo(() => Array.from({ length: Math.max(floors, 1) }, (_, k) => k), [floors]);
  const X = (x: number) => x - L / 2;
  return (
    <group>
      {list.map((k) => (
        <group key={k} ref={(g) => { groups.current[k] = g; }}>
          <Floor option={option} k={k} h={floorH} open={parking && k === 0} columns={columns} />
        </group>
      ))}
      <group ref={roof} position={[0, floors * floorH, 0]}>
        {[[0, -D / 2, L, 0.15], [0, D / 2, L, 0.15], [-L / 2, 0, 0.15, D], [L / 2, 0, 0.15, D]].map(([x, z, w, d], j) => (
          <mesh key={j} position={[x, PARAPET / 2, z]}><boxGeometry args={[w, PARAPET, d]} /><meshStandardMaterial color={COLOR.wall} /></mesh>
        ))}
        {option.core && floors > 1 && (
          <mesh position={[X(option.core.x + option.core.w / 2), HEAD / 2, -D / 2 + Math.min(D, 6) / 2]}><boxGeometry args={[option.core.w, HEAD, Math.min(D, 6)]} /><meshStandardMaterial color={COLOR.core} /></mesh>
        )}
      </group>
    </group>
  );
}

export default function Building3D(props: Building3DProps) {
  const { lengthM: L, widthM: D } = props.option.footprint;
  const H = props.floors * props.floorH;
  const distance = Math.max(L, D, H) * 1.5 + 10;
  const target: [number, number, number] = [0, Math.min(H / 2, 30), 0];
  return (
    <div className="h-full w-full" role="img" aria-label={props.label} data-testid="view-3d">
      <Canvas gl={{ preserveDrawingBuffer: true, antialias: true }} camera={{ fov: 40, near: 0.5, far: 6000 }} dpr={[1, 2]}
        onCreated={({ gl }) => { gl.setClearColor('#e0f2fe'); props.onCanvas?.(gl.domElement); }}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[60, 120, 80]} intensity={1.6} />
        <directionalLight position={[-80, 60, -40]} intensity={0.5} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}><planeGeometry args={[L * 3 + 60, D * 3 + 60]} /><meshStandardMaterial color={COLOR.ground} /></mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, D / 2 + 9]}><planeGeometry args={[L * 3 + 60, 6]} /><meshStandardMaterial color={COLOR.road} /></mesh>
        <Building {...props} />
        <Controls target={target} distance={distance} />
      </Canvas>
    </div>
  );
}
