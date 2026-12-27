import type { ClubId, GameConfig } from '@mine-golf/shared/config';
import { swayForClub } from '@mine-golf/shared/clubs';
import { clamp, lerp } from '@mine-golf/shared/math';

export type SwayPhase = 'address' | 'backswing' | 'downswing';
export type ClubfaceButton = 'clockwise' | 'counterclockwise' | 'left' | 'right';

export interface ClubfaceState {
  /** Clubhead position across the ball, seen from above. Positive is right. */
  xMm: number;
  /** Positive is clockwise from above: open for a right-hander. */
  faceDeg: number;
}

interface HistoryEntry extends ClubfaceState { t: number }
interface HeldButton { since: number }

const STEP_S = 1 / 240;
const HISTORY_S = 0.6;
const MAX_CATCH_UP_S = 5;
/**
 * Relative frequencies and sizes of the waves summed for each motion. The main wave swings by exactly the
 * club's sway size; the others keep it unpredictable. Their rates never line up, so the pattern never loops.
 */
const WAVES = [
  { rate: 1, weight: 1 },
  { rate: 1.618, weight: 0.45 },
  { rate: 2.513, weight: 0.2 },
];

/**
 * The clubface on screen. It never stops moving: a slow drift the player corrects,
 * with a faster wobble on top. Stepped at a fixed rate so frame rate has no effect.
 */
export class Clubface {
  private time = 0;
  private started = false;
  private driftTime = 0;
  private wobbleTime = 0;
  private phase: SwayPhase = 'address';
  private wobbleSize = 1;
  private readonly correction: ClubfaceState = { xMm: 0, faceDeg: 0 };
  private readonly held = new Map<ClubfaceButton, HeldButton>();
  private readonly phases: number[];
  private history: HistoryEntry[] = [];

  constructor(private readonly cfg: GameConfig, private readonly club: () => ClubId, random: () => number = Math.random) {
    this.phases = Array.from({ length: WAVES.length * 4 }, () => random() * Math.PI * 2);
  }

  setPhase(phase: SwayPhase): void {
    this.phase = phase;
  }

  /** Centres the player's corrections, keeping the sway itself running. */
  recentre(): void {
    this.correction.xMm = 0;
    this.correction.faceDeg = 0;
  }

  press(button: ClubfaceButton): void {
    if (this.held.has(button)) return;
    this.held.set(button, { since: this.time });
    const { nudgeMm, nudgeDeg } = this.cfg.buttons;
    this.push(button, nudgeMm * this.rate, nudgeDeg * this.rate);
  }

  release(button: ClubfaceButton): void {
    this.held.delete(button);
  }

  releaseAll(): void {
    this.held.clear();
  }

  /** Advance to a time in milliseconds. */
  advance(tMs: number): void {
    const target = tMs / 1000;
    // After a long gap, such as a hidden tab, carry on from now instead of catching up.
    if (!this.started || target - this.time > MAX_CATCH_UP_S) {
      this.started = true;
      this.time = target;
    }
    while (this.time + STEP_S <= target) this.step();
  }

  get current(): ClubfaceState {
    return this.compose();
  }

  /** Where the face was at a moment in the recent past, for impacts between frames. */
  at(tMs: number): ClubfaceState {
    const t = tMs / 1000;
    const { history } = this;
    const newest = history[history.length - 1];
    if (!newest || t >= newest.t) return this.compose();
    for (let i = history.length - 1; i > 0; i--) {
      const a = history[i - 1]!;
      const b = history[i]!;
      if (a.t <= t) {
        const f = clamp((t - a.t) / (b.t - a.t), 0, 1);
        return { xMm: lerp(a.xMm, b.xMm, f), faceDeg: lerp(a.faceDeg, b.faceDeg, f) };
      }
    }
    return history[0]!;
  }

  private get rate(): number {
    return this.phase === 'downswing' ? this.cfg.buttons.downswingRate : 1;
  }

  private step(): void {
    const { sway, buttons } = this.cfg;
    const phase = sway.phase[this.phase];
    this.time += STEP_S;
    this.driftTime += STEP_S * phase.drift * sway.driftSpeed;
    this.wobbleTime += STEP_S * sway.wobbleSpeed;
    this.wobbleSize += (phase.wobble - this.wobbleSize) * (1 - Math.exp(-STEP_S / sway.phaseBlendS));
    for (const [button, { since }] of this.held) {
      if (this.time - since < buttons.holdDelayS) continue;
      this.push(button, buttons.holdMmPerS * STEP_S * this.rate, buttons.holdDegPerS * STEP_S * this.rate);
    }
    this.history.push({ t: this.time, ...this.compose() });
    if (this.history.length > HISTORY_S / STEP_S) this.history.shift();
  }

  private push(button: ClubfaceButton, mm: number, deg: number): void {
    const { maxOffsetMm, maxFaceDeg } = this.cfg.buttons;
    const c = this.correction;
    if (button === 'left' || button === 'right') {
      c.xMm = clamp(c.xMm + (button === 'right' ? mm : -mm), -maxOffsetMm, maxOffsetMm);
    } else {
      c.faceDeg = clamp(c.faceDeg + (button === 'clockwise' ? deg : -deg), -maxFaceDeg, maxFaceDeg);
    }
  }

  private compose(): ClubfaceState {
    const { driftPeriodS, wobblePeriodS, wobbleShare } = this.cfg.sway;
    const size = swayForClub(this.club(), this.cfg);
    const motion = (channel: number) =>
      this.wave(channel, this.driftTime / driftPeriodS) +
      this.wave(channel + 2, this.wobbleTime / wobblePeriodS) * wobbleShare * this.wobbleSize;
    return {
      xMm: motion(0) * size.positionMm + this.correction.xMm,
      faceDeg: motion(1) * size.rotationDeg + this.correction.faceDeg,
    };
  }

  private wave(channel: number, cycles: number): number {
    return WAVES.reduce((sum, w, i) =>
      sum + w.weight * Math.sin(cycles * w.rate * Math.PI * 2 + this.phases[channel * WAVES.length + i]!), 0);
  }
}
