import type { ClubId, GameConfig } from '@mine-golf/shared/config';
import { targetSwingSpeed } from '@mine-golf/shared/clubs';
import { DEG, clamp, lerp } from '@mine-golf/shared/math';
import { clubHeightFromHands, swingPower } from '@mine-golf/shared/shot';
import { BALL_RADIUS, type PolarPoint } from './padGeometry.ts';

export interface SwingSample extends PolarPoint {
  /** Milliseconds, from the pointer event. The angle and radius are the golfer's hands. */
  t: number;
}

export type SwingPhase = 'idle' | 'address' | 'backswing' | 'downswing' | 'through';

export interface SwingImpact {
  /** When the hands came back to the ball, interpolated between pointer samples. */
  t: number;
  cap: number;
  speedRatio: number;
  power: number;
  heightMm: number;
  pathDeg: number;
}

/**
 * Turns timestamped finger positions into a swing. It only sees angles and ring radii,
 * so results do not depend on screen size, and it interpolates between samples,
 * so they do not depend on how often the browser reports the finger.
 */
export class SwingTracker {
  phase: SwingPhase = 'idle';
  angleDeg = 0;
  radius = 1;
  private topDeg = 0;
  private lowDeg = 0;
  private trail: SwingSample[] = [];

  constructor(private readonly cfg: GameConfig, private readonly club: () => ClubId) {}

  /** 0 to 1: the most power this backswing allows. */
  get cap(): number {
    return clamp(this.topDeg / this.cfg.swing.fullBackswingDeg, 0, 1);
  }

  /** Power the shot would have if the ball were struck at the current speed. */
  get livePower(): number {
    return this.phase === 'downswing' || this.phase === 'through' ? swingPower(this.cap, this.recentSpeedRatio()) : 0;
  }

  get active(): boolean {
    return this.phase === 'address' || this.phase === 'backswing' || this.phase === 'downswing';
  }

  /** Path so far through the downswing, for the live ball-path preview. */
  get livePathDeg(): number {
    return this.phase === 'downswing' ? this.fitPath(this.angleDeg) : 0;
  }

  begin(sample: SwingSample): boolean {
    // Anywhere along the club at address works, from the hands on the ring down to the clubhead.
    const across = sample.radius * Math.sin(sample.angleDeg * DEG);
    const down = sample.radius * Math.cos(sample.angleDeg * DEG);
    const reach = Math.hypot(across, down - clamp(down, 1, BALL_RADIUS));
    if (reach > this.cfg.swing.grabRadius) return false;
    this.phase = 'address';
    this.topDeg = 0;
    this.trail = [{ ...sample }];
    this.angleDeg = sample.angleDeg;
    this.radius = sample.radius;
    return true;
  }

  move(raw: SwingSample): SwingImpact | null {
    if (this.phase === 'idle') return null;
    const last = this.trail[this.trail.length - 1]!;
    const sample = { ...raw, angleDeg: unwrap(raw.angleDeg, last.angleDeg), t: Math.max(raw.t, last.t) };
    this.angleDeg = sample.angleDeg;
    this.radius = sample.radius;
    if (this.phase === 'through') return null;
    this.trail.push(sample);

    const { swing } = this.cfg;
    if (this.phase === 'address') {
      if (sample.angleDeg >= swing.startDeg) {
        this.phase = 'backswing';
        this.topDeg = sample.angleDeg;
      }
      return null;
    }

    if (this.phase === 'backswing') {
      if (sample.angleDeg >= this.topDeg) {
        this.topDeg = Math.min(sample.angleDeg, swing.maxBackswingDeg);
        this.trail = [sample];
        return null;
      }
      if (this.topDeg - sample.angleDeg < swing.reverseDeg && sample.angleDeg > 0) return null;
      if (this.topDeg < swing.minBackswingDeg) {
        if (sample.angleDeg < swing.startDeg) {
          this.phase = 'address';
          this.topDeg = 0;
          this.trail = [sample];
        }
        return null;
      }
      this.phase = 'downswing';
      this.lowDeg = sample.angleDeg;
    }

    if (sample.angleDeg <= 0) return this.strike(this.sampleAt(0));

    this.lowDeg = Math.min(this.lowDeg, sample.angleDeg);
    if (sample.angleDeg - this.lowDeg > swing.reverseDeg) {
      // Going back up again: this is a new backswing from here.
      this.phase = 'backswing';
      this.topDeg = sample.angleDeg;
      this.trail = [sample];
    }
    return null;
  }

  /** Finger lifted. Late in the downswing the club carries on through; otherwise the swing is cancelled. */
  end(): SwingImpact | null {
    const { commitDeg, commitMinDegPerS } = this.cfg.swing;
    if (this.phase === 'downswing' && this.angleDeg <= commitDeg) {
      const speed = this.speedOver(this.angleDeg);
      if (speed >= commitMinDegPerS) {
        const last = this.trail[this.trail.length - 1]!;
        this.trail.push({ t: last.t + (last.angleDeg / speed) * 1000, angleDeg: 0, radius: last.radius });
        const impact = this.strike(this.sampleAt(0));
        this.cancel();
        return impact;
      }
    }
    this.cancel();
    return null;
  }

  cancel(): void {
    this.phase = 'idle';
    this.topDeg = 0;
    this.trail = [];
  }

  private strike(at: SwingSample): SwingImpact {
    const speedRatio = this.speedOver(0) / targetSwingSpeed(this.club(), this.cfg);
    const pathDeg = this.fitPath(0);
    this.phase = 'through';
    return {
      t: at.t,
      cap: this.cap,
      speedRatio,
      power: swingPower(this.cap, speedRatio),
      heightMm: clubHeightFromHands(at.radius, this.cfg),
      pathDeg,
    };
  }

  private recentSpeedRatio(): number {
    return this.speedOver(this.angleDeg) / targetSwingSpeed(this.club(), this.cfg);
  }

  /** Average speed through the last few degrees above an angle, degrees per second. */
  private speedOver(angleDeg: number): number {
    const from = this.sampleAt(Math.min(angleDeg + this.cfg.swing.speedWindowDeg, this.trail[0]?.angleDeg ?? 0));
    const to = this.sampleAt(angleDeg);
    const seconds = (to.t - from.t) / 1000;
    const swept = from.angleDeg - to.angleDeg;
    if (swept <= 0) return 0;
    return swept / Math.max(seconds, 1e-3);
  }

  /** Least-squares slope of the hands' distance through the last 30 degrees: growing is in-to-out. */
  private fitPath(angleDeg: number): number {
    const { pathWindowDeg, pathGain, maxPathDeg } = this.cfg.swing;
    const top = Math.min(angleDeg + pathWindowDeg, this.trail[0]?.angleDeg ?? 0);
    if (top - angleDeg < 1) return 0;
    const count = 16;
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    for (let i = 0; i < count; i++) {
      const angle = lerp(top, angleDeg, i / (count - 1));
      const x = (top - angle) * DEG;
      const y = this.sampleAt(angle).radius;
      sumX += x;
      sumY += y;
      sumXX += x * x;
      sumXY += x * y;
    }
    const slope = (count * sumXY - sumX * sumY) / (count * sumXX - sumX * sumX);
    return clamp((Math.atan(slope) / DEG) * pathGain, -maxPathDeg, maxPathDeg);
  }

  /** The most recent moment the downswing passed an angle. */
  private sampleAt(angleDeg: number): SwingSample {
    for (let i = this.trail.length - 1; i > 0; i--) {
      const b = this.trail[i]!;
      const a = this.trail[i - 1]!;
      if (a.angleDeg >= angleDeg && b.angleDeg <= angleDeg) {
        const f = a.angleDeg > b.angleDeg ? (a.angleDeg - angleDeg) / (a.angleDeg - b.angleDeg) : 1;
        return { t: lerp(a.t, b.t, f), angleDeg, radius: lerp(a.radius, b.radius, f) };
      }
    }
    return this.trail[0] ?? { t: 0, angleDeg, radius: 1 };
  }
}

function unwrap(angleDeg: number, previousDeg: number): number {
  return previousDeg + ((((angleDeg - previousDeg + 180) % 360) + 360) % 360) - 180;
}
