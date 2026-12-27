export interface Vec3 { x: number; y: number; z: number }

export const YD = 0.9144;
export const FT = 0.3048;
export const MPH = 0.44704;
export const DEG = Math.PI / 180;
export const RPM = (2 * Math.PI) / 60;

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 1e-12 ? scale(a, 1 / l) : vec();
};

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpRange = (range: readonly number[], t: number): number =>
  lerp(range[0] ?? 0, range[1] ?? 0, clamp(t, 0, 1));
export const horizontalDistance = (a: { x: number; z: number }, b: { x: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.z - b.z);

/** World axes: x is right, y is up, -z is downrange. Positive yaw turns right. */
export const headingVector = (yawRad: number): Vec3 => vec(Math.sin(yawRad), 0, -Math.cos(yawRad));
export const headingTo = (from: { x: number; z: number }, to: { x: number; z: number }): number =>
  Math.atan2(to.x - from.x, -(to.z - from.z));
