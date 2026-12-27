import { describe, expect, it } from 'vitest';
import { cloneConfig, type ClubId } from '@mine-golf/shared/config';
import { clubheadRadius, fromPolar, layoutPad, toPolar, BALL_RADIUS } from './padGeometry.ts';
import { SwingTracker, type SwingImpact } from './swingTracker.ts';

interface Swing {
  hz?: number;
  offsetMs?: number;
  topDeg?: number;
  downDegPerS?: number;
  /** Hands radius for a given angle in the downswing. */
  radius?: (angleDeg: number) => number;
  club?: ClubId;
  pad?: ReturnType<typeof layoutPad>;
  stopAtDeg?: number;
}

const BACK_DEG_PER_S = 300;

/** Plays a swing through screen pixels, as the browser would report it. */
function play(swing: Swing) {
  const {
    hz = 120, offsetMs = 0, topDeg = 240, downDegPerS = 720, radius = () => 1, club = 'iron7',
    pad = layoutPad(350, 330, false), stopAtDeg = -40,
  } = swing;
  const cfg = cloneConfig();
  const tracker = new SwingTracker(cfg, () => club);
  const topMs = (topDeg / BACK_DEG_PER_S) * 1000;
  const endMs = topMs + ((topDeg - stopAtDeg) / downDegPerS) * 1000;
  const sample = (t: number) => {
    const angleDeg = t < topMs ? (t / 1000) * BACK_DEG_PER_S : topDeg - ((t - topMs) / 1000) * downDegPerS;
    const at = fromPolar({ angleDeg, radius: t < topMs ? 1 : radius(angleDeg) }, pad);
    return { t, ...toPolar(at.x, at.y, pad) };
  };
  const began = tracker.begin(sample(0));
  let impact: SwingImpact | null = null;
  for (let t = offsetMs; t <= endMs; t += 1000 / hz) impact ??= tracker.move(sample(t));
  return { impact, tracker, began, idealT: topMs + (topDeg / downDegPerS) * 1000 };
}

describe('swing', () => {
  it('a full backswing at the target speed on the hands ring is full power and dead on height', () => {
    const { impact } = play({});
    expect(impact!.cap).toBeCloseTo(1, 1);
    expect(impact!.power).toBeGreaterThan(0.97);
    expect(impact!.heightMm).toBeCloseTo(0, 1);
    expect(impact!.pathDeg).toBeCloseTo(0, 1);
  });

  it('backswing length caps power', () => {
    expect(play({ topDeg: 120 }).impact!.cap).toBeCloseTo(0.5, 1);
    expect(play({ topDeg: 300 }).impact!.cap).toBe(1);
  });

  it('a slow downswing loses power and a fast one gains none', () => {
    expect(play({ downDegPerS: 340 }).impact!.power).toBeCloseTo(0.5, 1);
    expect(play({ downDegPerS: 1100 }).impact!.power).toBeLessThanOrEqual(1);
    expect(play({ downDegPerS: 1100 }).impact!.speedRatio).toBeGreaterThan(1.5);
  });

  it('hands outside the ring strike low, inside strike high', () => {
    expect(play({ radius: () => 1.2 }).impact!.heightMm).toBeCloseTo(-20, 0);
    expect(play({ radius: () => 0.8 }).impact!.heightMm).toBeCloseTo(20, 0);
  });

  it('hands moving out through the last 30 degrees are in-to-out, and path clamps at 6', () => {
    const drift = (total: number) => (a: number) => 1 - total * (Math.max(0, Math.min(30, a)) / 30);
    expect(play({ radius: drift(0.05) }).impact!.pathDeg).toBeGreaterThan(2);
    expect(play({ radius: drift(-0.05) }).impact!.pathDeg).toBeLessThan(-2);
    expect(play({ radius: drift(0.5) }).impact!.pathDeg).toBe(6);
    expect(play({ radius: drift(-0.5) }).impact!.pathDeg).toBe(-6);
  });
});

describe('independent of frame rate and screen size', () => {
  const radius = (a: number) => 1.03 - Math.max(0, Math.min(60, a)) * 0.0008;
  const reference = play({ hz: 1000, radius }).impact!;

  it.each([30, 60, 90, 120, 240])('%d samples per second', (hz) => {
    for (const offsetMs of [0, 2, 5, 9]) {
      const { impact, idealT } = play({ hz, offsetMs, radius });
      expect(Math.abs(impact!.t - idealT)).toBeLessThan(1);
      expect(Math.abs(impact!.speedRatio - reference.speedRatio)).toBeLessThan(0.02);
      expect(Math.abs(impact!.heightMm - reference.heightMm)).toBeLessThan(1);
      expect(Math.abs(impact!.pathDeg - reference.pathDeg)).toBeLessThan(0.5);
      expect(Math.abs(impact!.cap - reference.cap)).toBeLessThan(0.05);
    }
  });

  it('small phone, large desktop and left-handed pads agree', () => {
    for (const pad of [layoutPad(300, 230, false), layoutPad(700, 900, false), layoutPad(350, 330, true)]) {
      const { impact } = play({ pad, radius, hz: 1000 });
      expect(impact!.heightMm).toBeCloseTo(reference.heightMm, 5);
      expect(impact!.power).toBeCloseTo(reference.power, 5);
      expect(impact!.pathDeg).toBeCloseTo(reference.pathDeg, 5);
    }
  });

  it('a flick that jumps over the ball between two samples still finds the impact', () => {
    const cfg = cloneConfig();
    const tracker = new SwingTracker(cfg, () => 'iron7');
    tracker.begin({ t: 0, angleDeg: 0, radius: 1 });
    tracker.move({ t: 400, angleDeg: 120, radius: 1 });
    tracker.move({ t: 500, angleDeg: 60, radius: 0.9 });
    const impact = tracker.move({ t: 600, angleDeg: -60, radius: 1.1 });
    expect(impact!.t).toBeCloseTo(550);
    expect(impact!.heightMm).toBeCloseTo(0);
  });
});

describe('cancelling', () => {
  it('lifting in the backswing or early in the downswing cancels', () => {
    const cfg = cloneConfig();
    const tracker = new SwingTracker(cfg, () => 'iron7');
    tracker.begin({ t: 0, angleDeg: 0, radius: 1 });
    tracker.move({ t: 300, angleDeg: 150, radius: 1 });
    expect(tracker.end()).toBeNull();
    expect(tracker.phase).toBe('idle');

    const early = play({ stopAtDeg: 100 });
    expect(early.tracker.phase).toBe('downswing');
    expect(early.tracker.end()).toBeNull();
  });

  it('lifting just before the ball carries the swing through', () => {
    const late = play({ stopAtDeg: 20 });
    expect(late.impact).toBeNull();
    const impact = late.tracker.end();
    expect(impact!.power).toBeGreaterThan(0.95);
    expect(Math.abs(impact!.t - late.idealT)).toBeLessThan(2);
  });

  it('only starts near the hands or the club below them', () => {
    const start = (angleDeg: number, radius: number) =>
      new SwingTracker(cloneConfig(), () => 'iron7').begin({ t: 0, angleDeg, radius });
    expect(start(0, 1)).toBe(true);
    expect(start(0, BALL_RADIUS)).toBe(true);
    expect(start(180, 1)).toBe(false);
    expect(start(90, 1)).toBe(false);
  });

  it('a tiny waggle does not hit the ball', () => {
    expect(play({ topDeg: 8 }).impact).toBeNull();
  });

  it('pumping back up starts a new backswing', () => {
    const tracker = new SwingTracker(cloneConfig(), () => 'iron7');
    tracker.begin({ t: 0, angleDeg: 0, radius: 1 });
    for (const [t, angleDeg] of [[200, 100], [400, 200], [500, 60], [700, 120]] as const) {
      tracker.move({ t, angleDeg, radius: 1 });
    }
    expect(tracker.phase).toBe('backswing');
    expect(tracker.cap).toBeCloseTo(0.5);
  });
});

describe('pad layout', () => {
  it('the ring is thumb-sized in phone portrait and the ball stays on the pad', () => {
    const pad = layoutPad(350, 320, false);
    expect(pad.ringRadius * 2).toBeGreaterThan(180);
    expect(pad.centerY + pad.ringRadius * (pad.ballRadius + pad.ballSize)).toBeLessThan(pad.height);
    expect(pad.centerY - pad.ringRadius).toBeGreaterThan(40);
  });

  it('the drawn clubhead clears the drawn ball exactly at the whiff height', () => {
    const cfg = cloneConfig();
    const ballTop = BALL_RADIUS - layoutPad(350, 320, false).ballSize;
    const missAt = 1 - (cfg.physics.ballRadius * 2000) / cfg.swing.handsToClubMm;
    expect(clubheadRadius(missAt, cfg)).toBeCloseTo(ballTop);
    expect(clubheadRadius(1, cfg)).toBeGreaterThan(ballTop);
  });
});
