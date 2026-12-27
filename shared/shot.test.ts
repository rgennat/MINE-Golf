import { describe, expect, it } from 'vitest';
import { swayForClub, suggestClub, targetSwingSpeed } from './clubs.ts';
import { CLUB_IDS, CONFIG, type ClubId } from './config.ts';
import { YD } from './math.ts';
import { simulateShot } from './physics/simulate.ts';
import {
  clubHeightFromHands, clubTouchesBall, overspeedError, resolveImpact, swingPower,
  type ImpactValues, type Launch, type ShotSetup,
} from './shot.ts';
import { createRange } from './terrain.ts';

const BALL_MM = CONFIG.physics.ballRadius * 1000;
const FULL_CLUBS = CLUB_IDS.filter((id) => id !== 'putter');

const hit = (impact: Partial<ImpactValues> = {}, setup: Partial<ShotSetup> = {}) =>
  resolveImpact(
    { power: 1, speedRatio: 1, faceDeg: 0, offsetMm: 0, heightMm: 0, pathDeg: 0, ...impact },
    { club: 'iron7', stance: 'middle', lie: 'fairway', leftHanded: false, puttScaleFt: 30, ...setup },
  );

const fly = (launch: Launch | null, club: ClubId = 'iron7') => {
  expect(launch, club).not.toBeNull();
  // Target moved out of the way so the flagstick cannot interfere.
  const terrain = { ...createRange(150), pin: { x: 60, z: 5 } };
  return simulateShot(launch!, { terrain, wind: { speedMph: 0, directionDeg: 0 }, start: { x: 0, z: 0 }, aimYaw: 0 });
};

const full = hit().launch!;
const speedShare = (impact: Partial<ImpactValues>) => hit(impact).launch!.ballSpeed / full.ballSpeed;

describe('contact', () => {
  it('Perfect: within 4 mm and near-ideal height, full speed and spin', () => {
    for (const offsetMm of [0, 4, -4]) {
      const shot = hit({ offsetMm, heightMm: 2 });
      expect(shot.contact).toBe('Perfect');
      expect(shot.launch).toMatchObject({ ballSpeed: full.ballSpeed, spinRpm: full.spinRpm });
    }
  });

  it('Good: within 10 mm, 95 to 99% speed', () => {
    for (const impact of [{ offsetMm: 4.1 }, { offsetMm: -7 }, { offsetMm: 10 }, { heightMm: 9 }, { heightMm: -9 }]) {
      expect(hit(impact).contact).toBe('Good');
      expect(speedShare(impact)).toBeGreaterThanOrEqual(0.95 - 1e-9);
      expect(speedShare(impact)).toBeLessThanOrEqual(0.99 + 1e-9);
    }
  });

  it('Heel and Toe: 10 to 22 mm off, 80 to 92% speed, with face twist and curve', () => {
    for (const [sign, contact] of [[-1, 'Heel'], [1, 'Toe']] as const) {
      for (const size of [10.1, 16, 22]) {
        const shot = hit({ offsetMm: sign * size });
        expect(shot.contact).toBe(contact);
        const share = shot.launch!.ballSpeed / full.ballSpeed;
        expect(share).toBeGreaterThanOrEqual(0.8 - 1e-9);
        expect(share).toBeLessThanOrEqual(0.92);
        expect(Math.sign(shot.launch!.axisTiltDeg)).toBe(-sign);
        expect(Math.sign(shot.launch!.startDeg)).toBe(-sign);
      }
    }
  });

  it('Shank: beyond 22 mm toward the heel, about 45 degrees offline, low and weak', () => {
    const shot = hit({ offsetMm: -22.1, faceDeg: -6 });
    expect(shot).toMatchObject({ contact: 'Shank', headline: 'SHANK', detail: null });
    expect(shot.launch!.startDeg).toBeCloseTo(45);
    expect(shot.launch!.launchDeg).toBeLessThan(full.launchDeg / 2);
    expect(shot.launch!.ballSpeed).toBeLessThan(full.ballSpeed / 2);
    expect(hit({ offsetMm: 22.1 }).contact).toBe('Toe');
  });

  it('Thin: low and hot, little spin, runs on', () => {
    const shot = hit({ heightMm: 14 });
    expect(shot.contact).toBe('Thin');
    expect(shot.launch!.launchDeg).toBeLessThan(full.launchDeg * 0.6);
    expect(shot.launch!.ballSpeed).toBeGreaterThan(full.ballSpeed * 0.85);
    expect(shot.launch!.spinRpm).toBeLessThan(full.spinRpm * 0.5);
    const thin = fly(shot.launch);
    const clean = fly(full);
    expect(thin.apex).toBeLessThan(clean.apex / 2);
    expect(thin.total - thin.carry).toBeGreaterThan(3 * (clean.total - clean.carry));
  });

  it('Topped: dribbles 5 to 30 yards with every club, swing and lie', () => {
    for (const club of FULL_CLUBS) {
      for (const heightMm of [22.1, 32, 42.6]) {
        for (const power of [0.05, 0.5, 1]) {
          for (const lie of ['fairway', 'tee'] as const) {
            const shot = hit({ heightMm, power }, { club, lie });
            expect(shot).toMatchObject({ contact: 'Topped', headline: 'TOPPED', detail: null });
            const yards = fly(shot.launch, club).total / YD;
            expect(yards).toBeGreaterThanOrEqual(5);
            expect(yards).toBeLessThanOrEqual(30);
          }
        }
      }
    }
  });

  it('Fat: 30 to 75% speed, worse the deeper it digs, and never a whiff', () => {
    let previous = 1;
    for (const heightMm of [-10.1, -20, -35, -200]) {
      const shot = hit({ heightMm });
      expect(shot.contact).toBe('Fat');
      const share = shot.launch!.ballSpeed / full.ballSpeed;
      expect(share).toBeGreaterThanOrEqual(0.3 - 1e-9);
      expect(share).toBeLessThanOrEqual(0.75);
      expect(share).toBeLessThanOrEqual(previous);
      previous = share;
    }
  });

  it('names the worse fault when height and heel/toe are both off, and charges for both', () => {
    expect(hit({ offsetMm: 12, heightMm: -30 }).contact).toBe('Fat');
    expect(hit({ offsetMm: 21, heightMm: -12 }).contact).toBe('Toe');
    expect(speedShare({ offsetMm: 21, heightMm: -12 })).toBeLessThan(speedShare({ offsetMm: 21 }));
  });
});

describe('whiff: only when the club makes no contact at all', () => {
  const { heelMm, toeMm } = CONFIG.heads.iron;

  it('over the ball: the thinnest touch is Topped, a hair higher is a Whiff', () => {
    expect(hit({ heightMm: 2 * BALL_MM - 0.01 }).contact).toBe('Topped');
    expect(hit({ heightMm: 2 * BALL_MM + 0.01 })).toMatchObject({
      contact: 'Whiff', headline: 'WHIFF', detail: null, launch: null,
    });
  });

  it('off the ends: the last sliver of toe or hosel still counts as contact', () => {
    expect(hit({ offsetMm: toeMm + BALL_MM - 0.01 }).contact).toBe('Toe');
    expect(hit({ offsetMm: toeMm + BALL_MM + 0.01 }).contact).toBe('Whiff');
    expect(hit({ offsetMm: -(heelMm + BALL_MM - 0.01) }).contact).toBe('Shank');
    expect(hit({ offsetMm: -(heelMm + BALL_MM + 0.01) }).contact).toBe('Whiff');
  });

  it('uses the round ball at the corner of the head, not two separate limits', () => {
    const side = 0.8 * BALL_MM;
    const up = 0.8 * BALL_MM;
    expect(hit({ offsetMm: toeMm + side }).contact).not.toBe('Whiff');
    expect(hit({ heightMm: BALL_MM + up }).contact).not.toBe('Whiff');
    expect(hit({ offsetMm: toeMm + side, heightMm: BALL_MM + up }).contact).toBe('Whiff');
  });

  it('depends on the size of the clubhead', () => {
    const offsetMm = CONFIG.heads.iron.toeMm + BALL_MM + 5;
    expect(hit({ offsetMm }, { club: 'iron7' }).contact).toBe('Whiff');
    expect(hit({ offsetMm }, { club: 'driver' }).contact).toBe('Toe');
  });

  it('a turned face covers less ground', () => {
    const offsetMm = toeMm + BALL_MM - 1;
    expect(clubTouchesBall(CONFIG.heads.iron, offsetMm, 0, 0)).toBe(true);
    expect(clubTouchesBall(CONFIG.heads.iron, offsetMm, 0, 20)).toBe(false);
  });

  it('swinging too hard makes contact worse but never turns a touch into a miss', () => {
    expect(hit({ heightMm: 2 * BALL_MM - 1, speedRatio: 2 }).contact).toBe('Topped');
    expect(hit({ offsetMm: toeMm + BALL_MM - 1, speedRatio: 2 }).contact).toBe('Toe');
  });

  it('every touch moves the ball, and a fainter touch moves it less', () => {
    const edge = toeMm + BALL_MM;
    const speeds = [22, 35, 50, edge - 0.01].map((offsetMm) => hit({ offsetMm }).launch!.ballSpeed);
    expect(speeds[3]).toBeGreaterThan(0);
    expect([...speeds].sort((a, b) => b - a)).toEqual(speeds);
  });
});

describe('hands and clubhead', () => {
  it('tracing the guide ring is the ideal strike; inside lifts the club, outside drops it', () => {
    expect(clubHeightFromHands(1)).toBe(0);
    expect(hit({ heightMm: clubHeightFromHands(1) }).contact).toBe('Perfect');
    expect(hit({ heightMm: clubHeightFromHands(1.15) }).contact).toBe('Fat');
    expect(hit({ heightMm: clubHeightFromHands(0.85) }).contact).toBe('Thin');
    expect(hit({ heightMm: clubHeightFromHands(0.7) }).contact).toBe('Topped');
    expect(hit({ heightMm: clubHeightFromHands(0.5) }).contact).toBe('Whiff');
  });

  it('stance changes launch and low point', () => {
    const [back, middle, forward] = (['back', 'middle', 'forward'] as const).map((stance) => hit({}, { stance }));
    expect(back!.launch!.launchDeg).toBeLessThan(middle!.launch!.launchDeg);
    expect(forward!.launch!.launchDeg).toBeGreaterThan(middle!.launch!.launchDeg);
    expect(hit({ heightMm: 9 }, { stance: 'back' }).contact).toBe('Thin');
    expect(hit({ heightMm: -9 }, { stance: 'forward' }).contact).toBe('Fat');
  });
});

describe('shape', () => {
  it.each([
    [0, 'Straight'], [1.4, 'Straight'], [-1.4, 'Straight'],
    [1.5, 'Fade'], [3, 'Fade'], [-1.5, 'Draw'], [-3, 'Draw'],
  ])('face %s to a square path: %s', (faceDeg, detail) => {
    expect(hit({ faceDeg })).toMatchObject({ shape: detail, startLine: null, detail });
  });

  it('over 5 degrees of face-to-path is a Slice or Hook', () => {
    expect(hit({ faceDeg: 1.5, pathDeg: -3.5 }).shape).toBe('Fade');
    expect(hit({ faceDeg: 1.5, pathDeg: -3.6 }).detail).toBe('Slice');
    expect(hit({ faceDeg: -1.5, pathDeg: 3.6 }).detail).toBe('Hook');
  });

  it('starts 80% on the face and 20% on the path', () => {
    expect(hit({ faceDeg: 2, pathDeg: -4 }).launch!.startDeg).toBeCloseTo(0.8);
    expect(hit({ faceDeg: 0, pathDeg: 5 }).launch!.startDeg).toBeCloseTo(1);
  });

  it('adds Push or Pull when the start line is over 3 degrees off', () => {
    expect(hit({ faceDeg: 3.7, pathDeg: 0 }).detail).toBe('Fade');
    expect(hit({ faceDeg: 3.8, pathDeg: 0 }).detail).toBe('Push Fade');
    expect(hit({ faceDeg: 4, pathDeg: 4 }).detail).toBe('Push');
    expect(hit({ faceDeg: -4, pathDeg: -4 }).detail).toBe('Pull');
    expect(hit({ faceDeg: 4, pathDeg: 6 }).detail).toBe('Push Draw');
    expect(hit({ faceDeg: 5, pathDeg: -3 }).detail).toBe('Push Slice');
    expect(hit({ faceDeg: -5, pathDeg: 3 }).detail).toBe('Pull Hook');
  });

  it('headline is the contact with the shape below, as in "THIN: Slice"', () => {
    expect(hit({ heightMm: 15, faceDeg: 3, pathDeg: -3 })).toMatchObject({ headline: 'THIN', detail: 'Slice' });
  });

  it('a slice curves right in flight and a hook left; a left-hander mirrors both', () => {
    for (const leftHanded of [false, true]) {
      const side = leftHanded ? -1 : 1;
      const slice = hit({ faceDeg: 1.5, pathDeg: -5 }, { leftHanded });
      const hook = hit({ faceDeg: -1.5, pathDeg: 5 }, { leftHanded });
      expect(slice.shape).toBe('Slice');
      expect(hook.shape).toBe('Hook');
      expect(fly(slice.launch).end.x * side).toBeGreaterThan(10);
      expect(fly(hook.launch).end.x * side).toBeLessThan(-10);
      expect(hit({ offsetMm: -25 }, { leftHanded }).launch!.startDeg).toBe(45 * side);
    }
  });
});

describe('power and speed', () => {
  it('final power is cap x speed factor, and the speed factor stops at 1', () => {
    expect(swingPower(0.8, 0.5)).toBeCloseTo(0.4);
    expect(swingPower(0.8, 1.6)).toBeCloseTo(0.8);
  });

  it('up to 15% over the target speed is free; beyond that contact error grows', () => {
    expect(overspeedError(1.15)).toBe(1);
    expect(overspeedError(1.4)).toBeGreaterThan(1.5);
    expect(hit({ offsetMm: 8, speedRatio: 1.15 }).contact).toBe('Good');
    expect(hit({ offsetMm: 8, speedRatio: 1.4 }).contact).toBe('Toe');
    expect(hit({ speedRatio: 1.4 }).launch!.ballSpeed).toBe(full.ballSpeed);
  });

  it('half power carries about half as far', () => {
    for (const club of FULL_CLUBS) {
      const share = fly(hit({ power: 0.5 }, { club }).launch).carry / fly(hit({}, { club }).launch).carry;
      expect(share).toBeGreaterThan(0.42);
      expect(share).toBeLessThan(0.58);
    }
  });
});

describe('putter', () => {
  it('has no fat, thin, topped or shank, whatever the hands do', () => {
    for (const heightMm of [-60, -15, 0, 15, 60]) {
      for (const offsetMm of [-40, 0, 40]) {
        expect(['Perfect', 'Good']).toContain(hit({ heightMm, offsetMm }, { club: 'putter' }).contact);
      }
    }
  });

  it('speed and start line come only from power and face', () => {
    const putt = hit({ power: 0.5, faceDeg: 2, pathDeg: 6, offsetMm: 8 }, { club: 'putter' });
    expect(putt.launch).toMatchObject({ startDeg: 2, launchDeg: 0, rolling: true });
    expect(putt.launch!.ballSpeed).toBe(hit({ power: 0.5 }, { club: 'putter' }).launch!.ballSpeed);
  });

  it('is a whiff only when the head misses the ball sideways', () => {
    const edge = CONFIG.heads.putter.toeMm + BALL_MM;
    expect(hit({ offsetMm: edge - 0.01 }, { club: 'putter' }).contact).toBe('Good');
    expect(hit({ offsetMm: edge + 0.01 }, { club: 'putter' }).contact).toBe('Whiff');
  });
});

describe('clubs', () => {
  it('sway matches the spec table and interpolates by length', () => {
    expect(swayForClub('driver')).toEqual({ positionMm: 14, rotationDeg: 5 });
    expect(swayForClub('iron7')).toEqual({ positionMm: 9, rotationDeg: 3.5 });
    for (const wedge of ['pw', 'gw', 'sw', 'lw'] as const) {
      expect(swayForClub(wedge)).toEqual({ positionMm: 6, rotationDeg: 2.5 });
    }
    expect(swayForClub('putter')).toEqual({ positionMm: 1.5, rotationDeg: 0.6 });
    const sizes = FULL_CLUBS.map((id) => swayForClub(id).positionMm);
    expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
    expect(targetSwingSpeed('driver')).toBeGreaterThan(targetSwingSpeed('lw'));
  });

  it('suggests a club by distance, and the putter on the green', () => {
    expect(suggestClub(158, 'fairway')).toBe('iron7');
    expect(suggestClub(300, 'tee')).toBe('driver');
    expect(suggestClub(20, 'fringe')).toBe('lw');
    expect(suggestClub(10, 'green')).toBe('putter');
  });
});
