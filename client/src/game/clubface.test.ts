import { describe, expect, it } from 'vitest';
import { cloneConfig, type ClubId } from '@mine-golf/shared/config';
import { Clubface, type SwayPhase } from './clubface.ts';

/** Repeatable random numbers. */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function build(club: ClubId = 'iron7', seed = 7, edit?: (cfg: ReturnType<typeof cloneConfig>) => void) {
  const cfg = cloneConfig();
  edit?.(cfg);
  return new Clubface(cfg, () => club, seeded(seed));
}

function run(face: Clubface, fromMs: number, toMs: number, hz = 60) {
  const out = [];
  for (let t = fromMs; t <= toMs; t += 1000 / hz) {
    face.advance(t);
    out.push(face.current);
  }
  return out;
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

describe('clubface sway', () => {
  it('never stops moving, in any phase', () => {
    for (const phase of ['address', 'backswing', 'downswing'] as SwayPhase[]) {
      const face = build('iron7', 3);
      face.setPhase(phase);
      const states = run(face, 1000, 9000, 20);
      for (let i = 10; i < states.length; i++) {
        const moved = Math.abs(states[i]!.xMm - states[i - 10]!.xMm) + Math.abs(states[i]!.faceDeg - states[i - 10]!.faceDeg);
        expect(moved).toBeGreaterThan(0);
      }
    }
  });

  it('is much steadier in the downswing, and the putter barely moves', () => {
    const motion = (phase: SwayPhase, club: ClubId = 'iron7') => {
      let total = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const face = build(club, seed);
        face.setPhase(phase);
        total += spread(run(face, 1000, 3000).slice(60).map((s) => s.xMm));
      }
      return total / 8;
    };
    expect(motion('downswing')).toBeLessThan(motion('backswing'));
    expect(motion('backswing')).toBeLessThan(motion('address'));
    expect(motion('address', 'putter')).toBeLessThan(motion('address') / 3);
  });

  it('carries the error at the start of the swing into the swing', () => {
    const face = build('driver', 5, (cfg) => { cfg.sway.wobbleShare = 0; });
    run(face, 1000, 4000);
    const before = face.current.xMm;
    face.setPhase('downswing');
    run(face, 4000, 4350);
    expect(Math.abs(face.current.xMm - before)).toBeLessThan(1);
  });

  it('does not depend on frame rate', () => {
    const at = (hz: number) => {
      const face = build();
      run(face, 1000, 3000, hz);
      face.advance(3000);
      return face.current;
    };
    expect(at(30).xMm).toBeCloseTo(at(144).xMm, 1);
    expect(at(30).faceDeg).toBeCloseTo(at(144).faceDeg, 1);
  });

  it('can look up where the face was between frames', () => {
    const face = build();
    run(face, 1000, 1990);
    face.advance(2000);
    const then = face.current;
    run(face, 2000, 2100);
    expect(face.at(2000).xMm).toBeCloseTo(then.xMm, 1);
  });
});

describe('clubface buttons', () => {
  const still = (cfg: ReturnType<typeof cloneConfig>) => { cfg.sway.positionScale = 0; cfg.sway.rotationScale = 0; };

  it('a tap nudges and a hold keeps moving', () => {
    const face = build('iron7', 1, still);
    face.advance(1000);
    face.press('right');
    face.advance(1080);
    face.release('right');
    const tap = face.current.xMm;
    expect(tap).toBeCloseTo(0.8);
    face.press('left');
    face.advance(2080);
    face.release('left');
    expect(face.current.xMm).toBeLessThan(-8);
  });

  it('clockwise and counterclockwise turn opposite ways, and two buttons work together', () => {
    const face = build('iron7', 1, still);
    face.advance(1000);
    face.press('clockwise');
    face.press('right');
    face.advance(1600);
    expect(face.current.faceDeg).toBeGreaterThan(1);
    expect(face.current.xMm).toBeGreaterThan(1);
    face.releaseAll();
    face.press('counterclockwise');
    face.advance(2600);
    expect(face.current.faceDeg).toBeLessThan(-1);
  });

  it('works at 40% rate in the downswing', () => {
    const held = (phase: SwayPhase) => {
      const face = build('iron7', 1, still);
      face.advance(1000);
      face.setPhase(phase);
      face.press('right');
      face.advance(1500);
      return face.current.xMm;
    };
    expect(held('downswing') / held('address')).toBeCloseTo(0.4, 1);
  });
});
