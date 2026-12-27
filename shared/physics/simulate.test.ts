import { describe, expect, it } from 'vitest';
import { CLUB_IDS, CONFIG, type ClubId } from '../config.ts';
import { DEG, FT, YD } from '../math.ts';
import { puttSpeed, resolveImpact, type Launch } from '../shot.ts';
import { aimAtPin, createRange, createSlopedGreen, type Terrain } from '../terrain.ts';
import { simulateShot, type Wind } from './simulate.ts';

const calm: Wind = { speedMph: 0, directionDeg: 0 };
const openRange: Terrain = { ...createRange(150), pin: { x: 60, z: 5 } };

const launchFor = (club: ClubId): Launch =>
  resolveImpact(
    { power: 1, speedRatio: 1, faceDeg: 0, offsetMm: 0, heightMm: 0, pathDeg: 0 },
    { club, stance: 'middle', lie: 'tee', leftHanded: false, puttScaleFt: 30 },
  ).launch!;

const fly = (launch: Launch, wind = calm, terrain = openRange, start = { x: 0, z: 0 }, aimYaw = 0) =>
  simulateShot(launch, { terrain, wind, start, aimYaw });

const roll = (terrain: Terrain, start: { x: number; z: number }, ballSpeed: number, aimYaw: number) =>
  fly({ ballSpeed, launchDeg: 0, startDeg: 0, spinRpm: 0, axisTiltDeg: 0, rolling: true }, calm, terrain, start, aimYaw);

/** SPEC.md section 6, written out here so a change to the config cannot move the target. */
const CARRY_TABLE: [ClubId, carryYd: number, launchDeg: number, spinRpm: number][] = [
  ['driver', 250, 12.0, 2600],
  ['wood3', 228, 12.0, 3500],
  ['hybrid', 205, 13.5, 4400],
  ['iron5', 185, 14.5, 5200],
  ['iron6', 172, 16.0, 5900],
  ['iron7', 160, 18.0, 6800],
  ['iron8', 148, 20.0, 7700],
  ['iron9', 135, 22.5, 8400],
  ['pw', 122, 25.0, 9100],
  ['gw', 108, 27.0, 9500],
  ['sw', 92, 30.0, 10000],
  ['lw', 75, 32.0, 10000],
];

describe('carry table: full, perfect shots at sea level with no wind', () => {
  it('covers every club except the putter', () => {
    expect(CARRY_TABLE.map(([club]) => club)).toEqual(CLUB_IDS.filter((id) => id !== 'putter'));
  });

  it.each(CARRY_TABLE)('%s carries %d yd at %d degrees and %d rpm, within 5%%', (club, carryYd, launchDeg, spinRpm) => {
    const launch = launchFor(club);
    const shot = fly(launch);
    expect(Math.abs(shot.carry / YD - carryYd)).toBeLessThanOrEqual(carryYd * 0.05);
    expect(Math.abs(launch.launchDeg - launchDeg)).toBeLessThanOrEqual(launchDeg * 0.05);
    expect(Math.abs(launch.spinRpm - spinRpm)).toBeLessThanOrEqual(spinRpm * 0.05);
    // The launch angle is also measured from the simulated flight, not just read back.
    const early = shot.points[1]!;
    const measured = Math.atan2(early.y - shot.points[0]!.y, Math.hypot(early.x, early.z)) / DEG;
    expect(Math.abs(measured - launchDeg)).toBeLessThanOrEqual(launchDeg * 0.05);
    expect(Math.abs(shot.end.x)).toBeLessThan(0.01);
  });
});

describe('flight', () => {
  it('a headwind shortens, a tailwind lengthens, and a crosswind drifts the ball', () => {
    const launch = launchFor('iron7');
    const still = fly(launch).carry;
    expect(fly(launch, { speedMph: 15, directionDeg: 180 }).carry).toBeLessThan(still - 5);
    expect(fly(launch, { speedMph: 15, directionDeg: 0 }).carry).toBeGreaterThan(still + 3);
    expect(fly(launch, { speedMph: 15, directionDeg: 90 }).end.x).toBeGreaterThan(5);
  });

  it('a driver runs on and a wedge stops', () => {
    const run = (club: ClubId) => { const s = fly(launchFor(club)); return (s.total - s.carry) / YD; };
    expect(run('driver')).toBeGreaterThan(10);
    expect(run('driver')).toBeLessThan(35);
    expect(Math.abs(run('sw'))).toBeLessThan(3);
  });

  it('extra backspin pulls the ball back on a green', () => {
    const green: Terrain = { ...openRange, surfaceAt: () => 'green' };
    const launch = { ...launchFor('sw'), spinRpm: 11500 };
    const shot = fly(launch, calm, green);
    expect(shot.total).toBeLessThan(shot.carry);
  });

  it('is deterministic', () => {
    expect(fly(launchFor('iron5'))).toEqual(fly(launchFor('iron5')));
  });
});

describe('greens', () => {
  const flat: Terrain = { ...openRange, surfaceAt: () => 'green' };

  it('stimps at 10: a ball released at 1.83 m/s rolls about 10 feet', () => {
    expect(roll(flat, { x: 0, z: 0 }, 1.83, 0).total / FT).toBeCloseTo(10, 0);
  });

  it('the putting bar distance is how far the ball rolls on the level', () => {
    for (const feet of [5, 20, 60]) {
      expect(roll(flat, { x: 0, z: 0 }, puttSpeed(feet * FT), 0).total / FT).toBeCloseTo(feet, 0);
    }
  });

  it('breaks down the slope, and rolls further downhill than uphill', () => {
    const slope = createSlopedGreen();
    const noHole: Terrain = { ...slope, pin: { x: 15, z: 15 } };
    expect(slope.height(1, 0)).toBeGreaterThan(slope.height(-1, 0));
    expect(roll(noHole, { x: 0, z: 6 }, 2, 0).end.x).toBeLessThan(-0.2);
    const uphill = roll(noHole, { x: 0, z: 0 }, 2, 0).total;
    const downhill = roll(noHole, { x: 0, z: 0 }, 2, Math.PI).total;
    expect(downhill).toBeGreaterThan(uphill * 1.2);
  });

  it('comes to rest on the sloped green', () => {
    const shot = roll({ ...createSlopedGreen(), pin: { x: 15, z: 15 } }, { x: 0, z: 3 }, 1.5, 0);
    expect(shot.events.at(-1)!.type).toBe('rest');
  });
});

describe('hole', () => {
  const green: Terrain = { ...createRange(150), surfaceAt: () => 'green', pin: { x: 0, z: -3 } };
  const speedAtHole = (v: number) => Math.sqrt(v * v + 2 * CONFIG.surfaces.green.rollDecel * 3);
  const putt = (v: number, missM = 0) => roll(green, { x: missM, z: 0 }, speedAtHole(v), 0);

  it('takes a dying putt in the middle or near the edge', () => {
    expect(putt(0.4).holed).toBe(true);
    expect(putt(0.4, 0.045).holed).toBe(true);
    expect(putt(0.4, 0.06).holed).toBe(false);
  });

  it('a fast putt off-centre lips out and changes direction', () => {
    const lip = putt(1.7, 0.04);
    expect(lip.holed).toBe(false);
    expect(lip.events.some((e) => e.type === 'lipOut')).toBe(true);
    // The hole is to the left of this ball's line, so the edge swings it left.
    expect(lip.end.x).toBeLessThan(0.03);
  });

  it('a very fast putt straight at the flagstick rebounds', () => {
    const shot = putt(5);
    expect(shot.holed).toBe(false);
    expect(shot.events.some((e) => e.type === 'flagstick')).toBe(true);
    expect(shot.end.z).toBeGreaterThan(-3);
  });

  it('a flying ball can hit the flagstick', () => {
    const shot = fly(
      { ballSpeed: 20, launchDeg: 8, startDeg: 0, spinRpm: 3000, axisTiltDeg: 0, rolling: false }, calm, green,
    );
    expect(shot.events[0]!.type).toBe('flagstick');
    expect(shot.points.every((p) => p.z > -3.05)).toBe(true);
    expect(shot.end.z).toBeGreaterThan(-3);
  });

  it('can be holed from the first putt on the practice green', () => {
    const slope = createSlopedGreen();
    const start = slope.starts[0]!;
    const makes = [];
    for (let aim = -2; aim <= 10; aim += 0.5) {
      for (let feet = 10; feet <= 16; feet += 0.5) {
        if (roll(slope, start, puttSpeed(feet * FT), aimAtPin(slope, start) + aim * DEG).holed) makes.push(aim);
      }
    }
    expect(makes.length).toBeGreaterThan(5);
    expect(Math.min(...makes)).toBeGreaterThan(0);
  });
});
