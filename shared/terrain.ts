import type { SurfaceId } from './config.ts';
import { FT, YD, headingTo, normalize, vec, type Vec3 } from './math.ts';

export type Point2 = readonly [x: number, z: number];

export interface SurfaceShape {
  surface: SurfaceId;
  points: readonly Point2[];
}

/** One playable area. The simulation and the renderer both sample these same functions. */
export interface Terrain {
  id: 'range' | 'green';
  name: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Surface wherever no shape applies. Later shapes sit on top of earlier ones. */
  base: SurfaceId;
  shapes: readonly SurfaceShape[];
  pin: { x: number; z: number };
  /** Places a ball can start from, played in order. */
  starts: readonly { x: number; z: number }[];
  /** The range puts the ball back on the tee; the green is played until holed. */
  resetAfterShot: boolean;
  height(x: number, z: number): number;
  normal(x: number, z: number): Vec3;
  surfaceAt(x: number, z: number): SurfaceId;
}

function insidePolygon(points: readonly Point2[], x: number, z: number): boolean {
  let inside = false;
  let [px, pz] = points[points.length - 1]!;
  for (const [cx, cz] of points) {
    if (cz > z !== pz > z && x < ((px - cx) * (z - cz)) / (pz - cz) + cx) inside = !inside;
    px = cx;
    pz = cz;
  }
  return inside;
}

function surfaceSampler(base: SurfaceId, shapes: readonly SurfaceShape[]) {
  return (x: number, z: number): SurfaceId => {
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (insidePolygon(shapes[i]!.points, x, z)) return shapes[i]!.surface;
    }
    return base;
  };
}

function rectangle(minX: number, maxX: number, minZ: number, maxZ: number): Point2[] {
  return [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
}

function ellipse(cx: number, cz: number, rx: number, rz: number, count = 48): Point2[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cz + Math.sin(a) * rz] as const;
  });
}

export function createRange(targetYd = 150): Terrain {
  const pin = { x: 0, z: -targetYd * YD };
  const shapes: SurfaceShape[] = [
    { surface: 'fairway', points: rectangle(-32 * YD, 32 * YD, -330 * YD, 6 * YD) },
    { surface: 'fringe', points: ellipse(pin.x, pin.z, 13 * YD, 11 * YD) },
    { surface: 'green', points: ellipse(pin.x, pin.z, 11 * YD, 9 * YD) },
    { surface: 'tee', points: rectangle(-5 * YD, 5 * YD, -3 * YD, 4 * YD) },
  ];
  return {
    id: 'range',
    name: 'Driving range',
    bounds: { minX: -70 * YD, maxX: 70 * YD, minZ: -340 * YD, maxZ: 12 * YD },
    base: 'rough',
    shapes,
    pin,
    starts: [{ x: 0, z: 0 }],
    resetAfterShot: true,
    height: () => 0,
    normal: () => vec(0, 1, 0),
    surfaceAt: surfaceSampler('rough', shapes),
  };
}

/** A tilted plane: falls to the left and slopes up away from the first putt. */
export function createSlopedGreen(rightRise = 0.022, backRise = 0.012): Terrain {
  const pin = { x: 0, z: 0 };
  const shapes: SurfaceShape[] = [
    { surface: 'fringe', points: ellipse(0, 1.5, 14.2, 18.2) },
    { surface: 'green', points: ellipse(0, 1.5, 13, 17) },
  ];
  const normal = normalize(vec(-rightRise, 1, backRise));
  return {
    id: 'green',
    name: 'Sloped green',
    bounds: { minX: -20, maxX: 20, minZ: -21, maxZ: 25 },
    base: 'rough',
    shapes,
    pin,
    starts: [
      { x: 0, z: 10 * FT },
      { x: 12 * FT, z: 16 * FT },
      { x: -14 * FT, z: -20 * FT },
      { x: 4 * FT, z: 45 * FT },
    ],
    resetAfterShot: false,
    height: (x, z) => x * rightRise - z * backRise,
    normal: () => normal,
    surfaceAt: surfaceSampler('rough', shapes),
  };
}

export const aimAtPin = (terrain: Terrain, from: { x: number; z: number }): number =>
  headingTo(from, terrain.pin);
