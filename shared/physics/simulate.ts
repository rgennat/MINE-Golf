import { CONFIG, type GameConfig, type SurfaceId } from '../config.ts';
import {
  DEG, MPH, RPM, add, clamp, cross, dot, headingVector, horizontalDistance, length, lerp, normalize, scale, sub, vec,
  type Vec3,
} from '../math.ts';
import type { Launch } from '../shot.ts';
import type { Terrain } from '../terrain.ts';

export interface Wind {
  speedMph: number;
  /** Direction the wind blows toward, in world yaw degrees: 0 is downrange, 90 is right. */
  directionDeg: number;
}

export interface TrajectoryPoint extends Vec3 { t: number }

export type BallEventType = 'bounce' | 'roll' | 'flagstick' | 'lipOut' | 'holed' | 'splash' | 'outOfBounds' | 'rest';

export interface BallEvent extends TrajectoryPoint {
  type: BallEventType;
  surface: SurfaceId;
  /** Speed into the ground for a bounce, otherwise overall speed. m/s */
  speed: number;
}

/** A complete shot. Clients play this back, so every screen shows the same flight. */
export interface Trajectory {
  points: TrajectoryPoint[];
  events: BallEvent[];
  duration: number;
  /** Metres along the ground to the first landing. Zero if the ball never flew. */
  carry: number;
  total: number;
  apex: number;
  end: Vec3;
  endSurface: SurfaceId;
  holed: boolean;
}

export interface ShotEnvironment {
  terrain: Terrain;
  wind: Wind;
  /** The pin is on the range only as a target, but can still be hit and holed. */
  start: { x: number; z: number };
  aimYaw: number;
}

interface Ball {
  pos: Vec3;
  vel: Vec3;
  spin: Vec3;
}

export function simulateShot(launch: Launch, env: ShotEnvironment, cfg: GameConfig = CONFIG): Trajectory {
  const { terrain } = env;
  const p = cfg.physics;
  const dt = 1 / p.stepHz;
  const radius = p.ballRadius;
  const startGround = terrain.height(env.start.x, env.start.z);
  const ball = launchBall(launch, env, vec(env.start.x, startGround + radius, env.start.z), cfg);
  const windAt = windProfile(env.wind, cfg);

  const points: TrajectoryPoint[] = [{ t: 0, ...ball.pos }];
  const events: BallEvent[] = [];
  let t = 0;
  let onGround = launch.rolling;
  let carry: number | null = onGround ? 0 : null;
  let apex = 0;
  let holed = false;
  let lipping = false;

  const record = (type: BallEventType, speed: number) => {
    events.push({ type, t, ...ball.pos, surface: terrain.surfaceAt(ball.pos.x, ball.pos.z), speed });
    points.push({ t, ...ball.pos });
  };

  const maxSteps = p.maxSeconds * p.stepHz;
  for (let step = 1; step <= maxSteps; step++) {
    t = step * dt;
    const before = ball.pos;

    if (onGround) {
      const moving = groundStep(ball, terrain, dt, cfg);
      const hole = checkHoleOnGround(ball, before, terrain, lipping, cfg);
      lipping = hole.lipping;
      if (hole.event === 'holed') {
        dropInHole(ball, terrain, radius);
        holed = true;
        record('holed', 0);
        break;
      }
      if (hole.event) record(hole.event, length(ball.vel));
      const surface = terrain.surfaceAt(ball.pos.x, ball.pos.z);
      if (surface === 'water' || surface === 'outOfBounds') {
        record(surface === 'water' ? 'splash' : 'outOfBounds', length(ball.vel));
        break;
      }
      if (!moving && hole.event === null) {
        record('rest', 0);
        break;
      }
    } else {
      flightStep(ball, terrain, windAt, dt, cfg);
      if (hitFlagInAir(ball, before, terrain, cfg)) record('flagstick', length(ball.vel));

      const ground = terrain.height(ball.pos.x, ball.pos.z);
      apex = Math.max(apex, ball.pos.y - radius - ground);
      if (ball.pos.y - radius <= ground && dot(ball.vel, terrain.normal(ball.pos.x, ball.pos.z)) < 0) {
        moveToGround(ball, before, terrain, radius);
        carry ??= horizontalDistance(env.start, ball.pos);

        const surface = terrain.surfaceAt(ball.pos.x, ball.pos.z);
        const horizontal = Math.hypot(ball.vel.x, ball.vel.z);
        if (horizontalDistance(ball.pos, terrain.pin) < cfg.hole.radius && horizontal < cfg.hole.flagCaptureSpeed) {
          dropInHole(ball, terrain, radius);
          holed = true;
          record('holed', horizontal);
          break;
        }
        if (surface === 'water' || surface === 'outOfBounds') {
          record(surface === 'water' ? 'splash' : 'outOfBounds', length(ball.vel));
          break;
        }
        const landingSpeed = -dot(ball.vel, terrain.normal(ball.pos.x, ball.pos.z));
        record('bounce', landingSpeed);
        onGround = bounce(ball, terrain, surface, cfg);
        if (onGround) record('roll', length(ball.vel));
      }
    }
    if (step % p.sampleEvery === 0) points.push({ t, ...ball.pos });
  }

  const last = points[points.length - 1]!;
  if (last.t < t) points.push({ t, ...ball.pos });
  return {
    points,
    events,
    duration: t,
    carry: carry ?? horizontalDistance(env.start, ball.pos),
    total: horizontalDistance(env.start, ball.pos),
    apex,
    end: ball.pos,
    endSurface: terrain.surfaceAt(ball.pos.x, ball.pos.z),
    holed,
  };
}

function launchBall(launch: Launch, env: ShotEnvironment, pos: Vec3, cfg: GameConfig): Ball {
  const yaw = env.aimYaw + launch.startDeg * DEG;
  const forward = headingVector(yaw);
  const right = vec(-forward.z, 0, forward.x);

  if (launch.rolling) {
    const normal = env.terrain.normal(pos.x, pos.z);
    const vel = scale(normalize(alongSurface(forward, normal)), launch.ballSpeed);
    return { pos, vel, spin: rollingSpin(vel, normal, cfg.physics.ballRadius) };
  }

  const up = Math.sin(launch.launchDeg * DEG);
  const flat = Math.cos(launch.launchDeg * DEG);
  const vel = scale(vec(forward.x * flat, up, forward.z * flat), launch.ballSpeed);
  const tilt = launch.axisTiltDeg * DEG;
  // Backspin turns about the axis pointing right; tilting it down on the right side curves the ball right.
  const axis = add(scale(right, Math.cos(tilt)), vec(0, -Math.sin(tilt), 0));
  return { pos, vel, spin: scale(axis, launch.spinRpm * RPM) };
}

function windProfile(wind: Wind, cfg: GameConfig): (height: number) => Vec3 {
  const base = scale(headingVector(wind.directionDeg * DEG), wind.speedMph * MPH);
  const { windExponent, windRefHeight } = cfg.physics;
  return (height) => scale(base, Math.pow(Math.max(height, 0.05) / windRefHeight, windExponent));
}

function flightStep(ball: Ball, terrain: Terrain, windAt: (h: number) => Vec3, dt: number, cfg: GameConfig): void {
  const p = cfg.physics;
  const height = ball.pos.y - terrain.height(ball.pos.x, ball.pos.z);
  const air = sub(ball.vel, windAt(height));
  const speed = length(air);
  let accel = vec(0, -p.gravity, 0);

  if (speed > 1e-6) {
    const spinRate = length(ball.spin);
    const spinRatio = (p.ballRadius * spinRate) / speed;
    const area = Math.PI * p.ballRadius * p.ballRadius;
    const pressure = (0.5 * p.airDensity * area * speed * speed) / p.ballMass;
    accel = add(accel, scale(air, (-pressure * (p.dragBase + p.dragSpin * Math.min(spinRatio, 1))) / speed));
    if (spinRate > 1e-6) {
      const lift = Math.min(p.liftScale * Math.pow(spinRatio, p.liftExponent), p.liftMax);
      accel = add(accel, scale(normalize(cross(ball.spin, air)), pressure * lift));
    }
  }

  const vel = add(ball.vel, scale(accel, dt));
  ball.pos = add(ball.pos, scale(add(ball.vel, vel), dt / 2));
  ball.vel = vel;
  ball.spin = scale(ball.spin, Math.exp(-dt / p.spinDecayS));
}

/** Slide the ball back along its last step to where it first touched the ground. */
function moveToGround(ball: Ball, before: Vec3, terrain: Terrain, radius: number): void {
  const clearance = (v: Vec3) => v.y - radius - terrain.height(v.x, v.z);
  const from = clearance(before);
  const to = clearance(ball.pos);
  const f = from > to ? clamp(from / (from - to), 0, 1) : 1;
  const x = lerp(before.x, ball.pos.x, f);
  const z = lerp(before.z, ball.pos.z, f);
  ball.pos = vec(x, terrain.height(x, z) + radius, z);
}

/** Restitution of turf falls as impact speed rises (Penner, 2002). */
function restitution(impactSpeed: number): number {
  if (impactSpeed > 20) return 0.12;
  return 0.51 - 0.0375 * impactSpeed + 0.000903 * impactSpeed * impactSpeed;
}

/** Returns true once the ball stays on the ground. */
function bounce(ball: Ball, terrain: Terrain, surfaceId: SurfaceId, cfg: GameConfig): boolean {
  const p = cfg.physics;
  const surface = cfg.surfaces[surfaceId];
  const ground = terrain.normal(ball.pos.x, ball.pos.z);
  const speed = length(ball.vel);
  const along = alongSurface(ball.vel, ground);
  const forward = normalize(along);
  const intoGround = Math.max(0, -dot(ball.vel, ground));

  // The ball digs a small pitch mark, so it rebounds off ground tilted back toward the golfer.
  const descentDeg = Math.asin(clamp(intoGround / Math.max(speed, 1e-6), 0, 1)) / DEG;
  const tilt = clamp(15.4 * (speed / 18.6) * (descentDeg / 44.4) * surface.softness, 0, p.maxLandingTiltDeg) * DEG;
  const normal = normalize(sub(scale(ground, Math.cos(tilt)), scale(forward, Math.sin(tilt))));

  const impact = Math.max(0, -dot(ball.vel, normal));
  const e = clamp(restitution(impact) * surface.bounce, 0, 0.85);
  const slip = contactSlip(ball, normal, p.ballRadius);
  const slipSpeed = length(slip);
  const grip = Math.min((2 / 7) * slipSpeed, surface.friction * (1 + e) * impact);
  const kick = slipSpeed > 1e-9 ? scale(slip, -grip / slipSpeed) : vec();

  ball.vel = add(add(ball.vel, scale(normal, (1 + e) * impact)), kick);
  ball.spin = add(ball.spin, spinFromKick(kick, normal, p.ballRadius));

  if (dot(ball.vel, ground) > p.settleSpeed) return false;
  ball.vel = alongSurface(ball.vel, ground);
  return true;
}

/** Moves the ball along the ground. Returns false when it comes to rest. */
function groundStep(ball: Ball, terrain: Terrain, dt: number, cfg: GameConfig): boolean {
  const p = cfg.physics;
  const surface = cfg.surfaces[terrain.surfaceAt(ball.pos.x, ball.pos.z)];
  const normal = terrain.normal(ball.pos.x, ball.pos.z);
  const slope = alongSurface(vec(0, -p.gravity, 0), normal);
  const slip = contactSlip(ball, normal, p.ballRadius);
  const slipSpeed = length(slip);
  const slideAccel = surface.friction * p.gravity * normal.y;
  const skidding = slipSpeed > 3.5 * slideAccel * dt;

  if (skidding) {
    const kick = scale(slip, (-slideAccel * dt) / slipSpeed);
    ball.spin = add(ball.spin, spinFromKick(kick, normal, p.ballRadius));
    ball.vel = add(ball.vel, add(kick, scale(slope, dt)));
  } else {
    ball.vel = add(ball.vel, scale(slope, (5 / 7) * dt));
  }

  const speed = length(ball.vel);
  const drop = surface.rollDecel * dt;
  ball.vel = speed > drop ? scale(ball.vel, (speed - drop) / speed) : vec();
  if (!skidding) ball.spin = rollingSpin(ball.vel, normal, p.ballRadius);

  const x = ball.pos.x + ball.vel.x * dt;
  const z = ball.pos.z + ball.vel.z * dt;
  ball.pos = vec(x, terrain.height(x, z) + p.ballRadius, z);
  ball.vel = keepSpeedAlong(ball.vel, terrain.normal(x, z));

  const slopeHolds = (5 / 7) * length(slope) <= surface.rollDecel;
  return skidding || !slopeHolds || length(ball.vel) > p.stopSpeed;
}

function checkHoleOnGround(
  ball: Ball, before: Vec3, terrain: Terrain, lipping: boolean, cfg: GameConfig,
): { event: 'holed' | 'lipOut' | 'flagstick' | null; lipping: boolean } {
  const h = cfg.hole;
  const { pin } = terrain;
  const closest = closestOnStep(before, ball.pos, pin);
  if (closest.distance >= h.radius) return { event: null, lipping: false };

  const speed = length(ball.vel);
  if (lipping) return speed < 0.3 ? { event: 'holed', lipping: false } : { event: null, lipping: true };
  if (speed < 1e-6) return { event: 'holed', lipping: false };

  const heading = scale(ball.vel, 1 / speed);
  const toPin = vec(pin.x - before.x, 0, pin.z - before.z);
  // Signed miss distance: positive when the hole is to the right of the ball's line.
  const miss = toPin.z * heading.x - toPin.x * heading.z;
  const offset = clamp(Math.abs(miss) / h.radius, 0, 1);
  const captureSpeed = h.maxCaptureSpeed * Math.sqrt(1 - offset * offset);
  if (speed <= captureSpeed) return { event: 'holed', lipping: false };

  const normal = terrain.normal(ball.pos.x, ball.pos.z);
  if (Math.abs(miss) < h.flagRadius + cfg.physics.ballRadius) {
    if (speed <= h.flagCaptureSpeed) return { event: 'holed', lipping: false };
    ball.vel = scale(turn(ball.vel, Math.PI - Math.sign(miss || 1) * offset * 1.2), h.flagBounce);
    ball.spin = rollingSpin(ball.vel, normal, cfg.physics.ballRadius);
    return { event: 'flagstick', lipping: true };
  }

  // Slower balls feel the edge for longer, so they swing further around the cup.
  const grab = clamp(h.maxCaptureSpeed / speed, 0, 1) * offset;
  ball.vel = scale(turn(ball.vel, Math.sign(miss) * h.lipDeflectDeg * DEG * grab), lerp(1, h.lipSpeedKeep, grab));
  ball.spin = rollingSpin(ball.vel, normal, cfg.physics.ballRadius);
  return { event: 'lipOut', lipping: true };
}

function hitFlagInAir(ball: Ball, before: Vec3, terrain: Terrain, cfg: GameConfig): boolean {
  const { pin } = terrain;
  const reach = cfg.hole.flagRadius + cfg.physics.ballRadius;
  const base = terrain.height(pin.x, pin.z);
  const closest = closestOnStep(before, ball.pos, pin);
  if (closest.distance > reach) return false;
  const y = lerp(before.y, ball.pos.y, closest.f);
  if (y < base || y > base + cfg.hole.flagHeight) return false;

  const contact = vec(lerp(before.x, ball.pos.x, closest.f), y, lerp(before.z, ball.pos.z, closest.f));
  const heading = normalize(vec(ball.vel.x, 0, ball.vel.z));
  const side = vec(contact.x - pin.x, 0, contact.z - pin.z);
  // Push out along the line from the flagstick to where the ball's surface first met it.
  const depth = Math.sqrt(Math.max(0, reach * reach - closest.distance * closest.distance));
  const out = normalize(sub(side, scale(heading, depth)));
  const into = dot(ball.vel, out);
  if (into >= 0) return false;
  ball.vel = sub(ball.vel, scale(out, (1 + cfg.hole.flagBounce) * into));
  ball.pos = vec(pin.x + out.x * (reach + 1e-4), y, pin.z + out.z * (reach + 1e-4));
  return true;
}

function closestOnStep(from: Vec3, to: Vec3, pin: { x: number; z: number }): { distance: number; f: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const span = dx * dx + dz * dz;
  const f = span > 0 ? clamp(((pin.x - from.x) * dx + (pin.z - from.z) * dz) / span, 0, 1) : 0;
  return { distance: Math.hypot(from.x + dx * f - pin.x, from.z + dz * f - pin.z), f };
}

function dropInHole(ball: Ball, terrain: Terrain, radius: number): void {
  const { x, z } = terrain.pin;
  ball.pos = vec(x, terrain.height(x, z) - radius, z);
  ball.vel = vec();
}

function alongSurface(v: Vec3, normal: Vec3): Vec3 {
  return sub(v, scale(normal, dot(v, normal)));
}

function keepSpeedAlong(v: Vec3, normal: Vec3): Vec3 {
  return scale(normalize(alongSurface(v, normal)), length(v));
}

/** Velocity of the ball's surface where it touches the ground. */
function contactSlip(ball: Ball, normal: Vec3, radius: number): Vec3 {
  return add(alongSurface(ball.vel, normal), cross(ball.spin, scale(normal, -radius)));
}

/** Spin change for a solid sphere given a velocity change applied at its contact point. */
function spinFromKick(kick: Vec3, normal: Vec3, radius: number): Vec3 {
  return scale(cross(scale(normal, -1), kick), 5 / (2 * radius));
}

function rollingSpin(vel: Vec3, normal: Vec3, radius: number): Vec3 {
  return scale(cross(normal, vel), 1 / radius);
}

/** Turns a velocity about the vertical. Positive angles turn right. */
function turn(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return vec(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
}
