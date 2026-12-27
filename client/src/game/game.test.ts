import { beforeEach, describe, expect, it } from 'vitest';
import { cloneConfig } from '@mine-golf/shared/config';
import { layoutPad } from '../input/padGeometry.ts';
import { Game } from './game.ts';

let game: Game;
let now: number;

/** A game whose clubface holds still, so each test controls the strike. */
function start(leftHanded = false): void {
  const cfg = cloneConfig();
  cfg.sway.positionScale = 0;
  cfg.sway.rotationScale = 0;
  game = new Game(cfg, layoutPad(350, 330, leftHanded));
  game.setLeftHanded(leftHanded);
  now = 1000;
  game.update(now);
}

function wait(ms: number): void {
  for (const end = now + ms; now < end;) game.update((now += 16));
}

function swing({ radius = 1, topDeg = 240, downDegPerS = 700 } = {}): void {
  expect(game.swingStart({ t: now, angleDeg: 0, radius: 1 })).toBe(true);
  const step = 8;
  for (let a = 0; a < topDeg; a += step * 0.35) game.swingMove({ t: (now += step), angleDeg: wrap(a), radius: 1 });
  for (let a = topDeg; a > -20; a -= (step * downDegPerS) / 1000) {
    game.swingMove({ t: (now += step), angleDeg: wrap(a), radius: a < 60 ? radius : 1 });
  }
  game.swingEnd();
  game.update(now);
}

const wrap = (deg: number) => ((deg + 180) % 360) - 180;

beforeEach(() => start());

describe('lock', () => {
  it('practice swings report the strike but never hit the ball', () => {
    swing();
    expect(game.notification).toMatchObject({ headline: 'PERFECT', practice: true });
    expect(game.readouts!.launchDeg).toBeGreaterThan(0);
    expect(game).toMatchObject({ strokes: 0, phase: 'address', locked: true });
  });

  it('unlocked swings hit, count a stroke and relock', () => {
    game.toggleLock();
    swing();
    expect(game).toMatchObject({ strokes: 1, phase: 'flight', locked: true });
    expect(game.swingStart({ t: now, angleDeg: 0, radius: 1 })).toBe(false);
  });
});

describe('results follow the hands', () => {
  it.each([[1, 'PERFECT'], [1.08, 'GOOD'], [1.2, 'FAT'], [0.85, 'THIN'], [0.7, 'TOPPED'], [0.58, 'TOPPED'], [0.56, 'WHIFF']])(
    'hands at %s of the ring: %s', (radius, headline) => {
      swing({ radius });
      expect(game.notification!.headline).toBe(headline);
    });

  it('heel and toe come from where the buttons left the club, mirrored for a left-hander', () => {
    for (const leftHanded of [false, true]) {
      for (const [button, headline] of [['right', leftHanded ? 'TOE' : 'HEEL'], ['left', leftHanded ? 'HEEL' : 'TOE']] as const) {
        start(leftHanded);
        game.pressFace(button);
        wait(850);
        game.releaseFace(button);
        swing();
        expect(game.notification!.headline).toBe(headline);
      }
    }
  });

  it('turning the clubface clockwise sends a right-hander right', () => {
    game.pressFace('clockwise');
    wait(700);
    game.releaseFace('clockwise');
    swing();
    expect(game.notification!.detail).toMatch(/Fade|Slice/);
  });
});

describe('a real shot', () => {
  it('shows the result, then a card, then puts the range ball back on the tee', () => {
    game.toggleLock();
    swing();
    expect(game.card).toBeNull();
    wait(1700);
    expect(game.notification).toBeNull();
    while (game.phase === 'flight') wait(16);
    wait(32);
    expect(game.card!.carryM).toBeGreaterThan(120);
    wait(3000);
    expect(game.phase).toBe('address');
    expect(game.distanceToPin).toBeCloseTo(150 * 0.9144, 1);
  });

  it('a whiff leaves the ball, counts the stroke and relocks', () => {
    game.setVenue('green');
    game.selectClub('lw');
    const before = game.distanceToPin;
    game.toggleLock();
    swing({ radius: 0.4 });
    expect(game.notification).toMatchObject({ headline: 'WHIFF', detail: null });
    expect(game).toMatchObject({ strokes: 1, locked: true });
    wait(6000);
    expect(game.phase).toBe('address');
    expect(game.distanceToPin).toBe(before);
  });
});

describe('putting', () => {
  it('starts with the putter, and how far the hands go back sets the distance', () => {
    game.setVenue('green');
    expect(game.clubId).toBe('putter');
    const roll = (topDeg: number) => {
      game.setVenue('green');
      game.toggleLock();
      swing({ topDeg, downDegPerS: 300, radius: 1.3 });
      expect(game.notification!.headline).toBe('PERFECT');
      game.skip();
      wait(2000);
      return game.card!.totalM;
    };
    const short = roll(60);
    expect(short).toBeGreaterThan(0.3);
    expect(roll(120)).toBeGreaterThan(short * 1.5);
  });

  it('plays on from where the ball stops until holed', () => {
    game.setVenue('green');
    const first = game.distanceToPin;
    game.toggleLock();
    swing({ topDeg: 60, downDegPerS: 300 });
    game.skip();
    wait(6000);
    expect(game).toMatchObject({ phase: 'address', strokes: 1, locked: true });
    expect(game.distanceToPin).toBeLessThan(first);
  });
});
