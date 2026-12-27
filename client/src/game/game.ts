import { suggestClub, puttScaleFt } from '@mine-golf/shared/clubs';
import type { ClubId, GameConfig, StanceId, SurfaceId } from '@mine-golf/shared/config';
import { DEG, FT, MPH, YD, clamp, horizontalDistance, lerp, type Vec3 } from '@mine-golf/shared/math';
import { simulateShot, type Trajectory } from '@mine-golf/shared/physics/simulate';
import {
  axisTilt, resolveImpact, type ImpactValues, type ShotOutcome, type ShotSetup,
} from '@mine-golf/shared/shot';
import { aimAtPin, createRange, createSlopedGreen, type Terrain } from '@mine-golf/shared/terrain';
import { BALL_RADIUS, clubheadRadius } from '../input/padGeometry.ts';
import { SwingTracker, type SwingImpact, type SwingSample } from '../input/swingTracker.ts';
import type { GameView, PadGeometry, PowerBarView, ShotEffect, ViewPhase } from '../render/api.ts';
import { Clubface, type ClubfaceButton } from './clubface.ts';

export type VenueId = Terrain['id'];

interface Shot {
  outcome: ShotOutcome;
  trajectory: Trajectory | null;
  /** Milliseconds on the same clock as pointer events. */
  startedAt: number;
  nextEvent: number;
}

export interface Notification {
  id: number;
  headline: string;
  detail: string | null;
  practice: boolean;
  until: number;
}

export interface ShotCard {
  putt: boolean;
  carryM: number;
  totalM: number;
  ballSpeedMph: number;
  launchDeg: number;
  spinRpm: number;
  holed: boolean;
  strike: string;
}

export interface SwingReadouts {
  launchDeg: number;
  pathDeg: number;
  spinRpm: number;
}

const STANCES: StanceId[] = ['back', 'middle', 'forward'];
const PLAYER = { id: 'you', name: 'You', color: '#ff7a1a' };
const EFFECT_LIFE_MS = 1500;
const FOLLOW_THROUGH_DEG = -165;
const FINISH_HOLD_MS = 1300;

export class Game {
  clubId: ClubId = 'iron7';
  stance: StanceId = 'middle';
  locked = true;
  leftHanded = false;
  mapExpanded = false;
  strokes = 0;
  phase: ViewPhase = 'address';
  terrain: Terrain;
  readouts: SwingReadouts | null = null;
  notification: Notification | null = null;
  card: ShotCard | null = null;
  readonly player = PLAYER;

  private readonly tracker: SwingTracker;
  private readonly clubface: Clubface;
  private ball: Vec3;
  private startIndex = 0;
  private aimDeg = 0;
  private aimHeld: { direction: number; since: number } | null = null;
  private shot: Shot | null = null;
  private pendingCard: ShotCard | null = null;
  private cardUntil = 0;
  private settledUntil = 0;
  /** When the last swing passed the ball, for the follow-through. */
  private struckAt: number | null = null;
  private effects: (ShotEffect & { at: number })[] = [];
  private nextId = 1;
  private now = 0;
  private pose = { handsDeg: 0, handsRadius: 1 };
  private holed = false;

  constructor(readonly cfg: GameConfig, private pad: PadGeometry) {
    this.tracker = new SwingTracker(cfg, () => this.clubId);
    this.clubface = new Clubface(cfg, () => this.clubId);
    this.terrain = createRange();
    this.ball = this.placeAt(0);
    this.resetForShot();
  }

  // ---- Player input -------------------------------------------------------

  setPad(pad: PadGeometry): void {
    this.pad = pad;
  }

  swingStart(sample: SwingSample): boolean {
    if (this.phase !== 'address' || this.tracker.active) return false;
    if (!this.tracker.begin(sample)) return false;
    this.struckAt = null;
    this.card = null;
    return true;
  }

  swingMove(sample: SwingSample): void {
    const impact = this.tracker.move(sample);
    this.syncSwayPhase();
    if (impact) this.strike(impact);
  }

  swingEnd(): void {
    const impact = this.tracker.end();
    this.syncSwayPhase();
    if (impact) this.strike(impact);
  }

  swingCancel(): void {
    this.tracker.cancel();
    this.syncSwayPhase();
  }

  pressFace(button: ClubfaceButton): void {
    this.clubface.press(button);
  }

  releaseFace(button: ClubfaceButton): void {
    this.clubface.release(button);
  }

  pressAim(direction: number): void {
    if (!this.canAdjust) return;
    this.aimHeld = { direction, since: this.now };
    this.aimDeg += direction * (this.putting ? this.cfg.buttons.puttAimNudgeDeg : this.cfg.buttons.aimNudgeDeg);
  }

  releaseAim(): void {
    this.aimHeld = null;
  }

  releaseEverything(): void {
    this.clubface.releaseAll();
    this.releaseAim();
    this.swingCancel();
  }

  toggleLock(): void {
    if (!this.canAdjust) return;
    this.locked = !this.locked;
    if (!this.locked) this.card = null;
  }

  cycleStance(): void {
    if (!this.canAdjust) return;
    this.stance = STANCES[(STANCES.indexOf(this.stance) + 1) % STANCES.length]!;
  }

  selectClub(club: ClubId): void {
    if (!this.canAdjust) return;
    this.clubId = club;
    this.clubface.recentre();
  }

  setLeftHanded(leftHanded: boolean): void {
    if (!this.canAdjust) return;
    this.leftHanded = leftHanded;
    this.clubface.recentre();
  }

  setVenue(id: VenueId): void {
    this.terrain = id === 'range' ? createRange() : createSlopedGreen();
    this.startIndex = 0;
    this.abandonShot();
    this.placeForNewHole();
  }

  /** The next putt on the green, or a fresh ball on the range. */
  nextStart(): void {
    this.startIndex = (this.startIndex + 1) % this.terrain.starts.length;
    this.abandonShot();
    this.placeForNewHole();
  }

  /** Jump to the end of the roll-out. */
  skip(): void {
    if (this.phase === 'flight' && this.shot?.trajectory) {
      this.finishFlight(this.shot.trajectory);
    } else if (this.phase === 'settled') {
      this.settledUntil = this.now;
    }
  }

  // ---- State the HUD shows ------------------------------------------------

  get putting(): boolean {
    return this.clubId === 'putter';
  }

  get canAdjust(): boolean {
    return this.phase === 'address' && !this.tracker.active;
  }

  get swinging(): boolean {
    return this.tracker.active;
  }

  get lie(): SurfaceId {
    return this.terrain.surfaceAt(this.ball.x, this.ball.z);
  }

  get distanceToPin(): number {
    return horizontalDistance(this.displayedBall(), this.terrain.pin);
  }

  get suggestedClub(): ClubId {
    return suggestClub(horizontalDistance(this.ball, this.terrain.pin) / YD, this.lie, this.cfg);
  }

  get aim(): number {
    return this.aimDeg;
  }

  get inFlight(): boolean {
    return this.phase === 'flight';
  }

  /** Face angle and side spin if the ball were struck right now, for a right-hander. */
  get facePreview(): { faceDeg: number; sideSpinRpm: number } {
    const { faceDeg } = this.faceForGolfer(this.clubface.current);
    if (this.putting) return { faceDeg, sideSpinRpm: 0 };
    const club = this.cfg.clubs[this.clubId];
    const tilt = axisTilt(faceDeg - this.tracker.livePathDeg, club.launchDeg, this.cfg);
    return { faceDeg, sideSpinRpm: club.spinRpm * Math.sin(tilt * DEG) };
  }

  // ---- Clock --------------------------------------------------------------

  update(nowMs: number): void {
    const dt = clamp((nowMs - this.now) / 1000, 0, 0.1);
    this.now = nowMs;
    this.clubface.advance(nowMs);
    this.updateAim(dt);
    this.updatePose(dt);

    if (this.phase === 'flight' && this.shot?.trajectory) this.updateFlight(this.shot, this.shot.trajectory);
    if (this.phase === 'settled' && nowMs >= this.settledUntil) this.nextShot();
    if (this.notification && nowMs >= this.notification.until) this.notification = null;
    if (this.pendingCard && !this.notification && this.phase !== 'flight') {
      this.card = this.pendingCard;
      this.pendingCard = null;
      this.cardUntil = nowMs + this.cfg.timing.cardS * 1000;
      this.settledUntil = Math.max(this.settledUntil, nowMs + this.cfg.timing.settleS * 1000);
    }
    if (this.card && nowMs >= this.cardUntil) this.card = null;
    this.effects = this.effects.filter((e) => nowMs - e.at < EFFECT_LIFE_MS);
  }

  private updateAim(dt: number): void {
    if (!this.aimHeld) return;
    if (!this.canAdjust) {
      this.aimHeld = null;
      return;
    }
    const { holdDelayS, aimHoldDegPerS, puttAimHoldDegPerS } = this.cfg.buttons;
    if ((this.now - this.aimHeld.since) / 1000 < holdDelayS) return;
    this.aimDeg += this.aimHeld.direction * (this.putting ? puttAimHoldDegPerS : aimHoldDegPerS) * dt;
  }

  private updatePose(dt: number): void {
    // After a practice swing the golfer settles back over the ball.
    if (this.struckAt !== null && this.phase === 'address' && this.now - this.struckAt > FINISH_HOLD_MS) this.struckAt = null;
    if (this.struckAt !== null) {
      const t = Math.max(0, this.now - this.struckAt) / 1000;
      const finish = this.putting ? -45 : FOLLOW_THROUGH_DEG;
      this.pose = { handsDeg: finish * (1 - Math.exp(-t * 6)), handsRadius: 1 };
    } else if (this.tracker.active) {
      this.pose = { handsDeg: this.tracker.angleDeg, handsRadius: this.tracker.radius };
    } else {
      const ease = 1 - Math.exp(-dt * 14);
      this.pose = {
        handsDeg: lerp(this.pose.handsDeg, 0, ease),
        handsRadius: lerp(this.pose.handsRadius, 1, ease),
      };
    }
  }

  private syncSwayPhase(): void {
    const { phase } = this.tracker;
    this.clubface.setPhase(phase === 'backswing' || phase === 'downswing' ? phase : 'address');
  }

  // ---- Shots --------------------------------------------------------------

  private strike(swing: SwingImpact): void {
    const face = this.faceForGolfer(this.clubface.at(swing.t));
    const impact: ImpactValues = {
      power: swing.power,
      speedRatio: swing.speedRatio,
      faceDeg: face.faceDeg,
      offsetMm: face.offsetMm,
      heightMm: swing.heightMm,
      pathDeg: swing.pathDeg,
    };
    const outcome = resolveImpact(impact, this.shotSetup(), this.cfg);
    const practice = this.locked;
    this.struckAt = this.now;
    this.readouts = {
      launchDeg: outcome.launch?.launchDeg ?? 0,
      pathDeg: swing.pathDeg,
      spinRpm: outcome.launch?.spinRpm ?? 0,
    };
    this.notification = {
      id: this.nextId++,
      headline: outcome.headline,
      detail: outcome.detail,
      practice,
      until: this.now + this.cfg.timing.notificationS * 1000,
    };
    if (practice) return;

    this.strokes += 1;
    this.locked = true;
    this.aimHeld = null;
    const lie = this.lie;
    const strikeText = describeStrike(impact, this.putting);
    if (!outcome.launch) {
      this.shot = { outcome, trajectory: null, startedAt: swing.t, nextEvent: 0 };
      this.pendingCard = {
        putt: this.putting, carryM: 0, totalM: 0, ballSpeedMph: 0, launchDeg: 0, spinRpm: 0, holed: false, strike: strikeText,
      };
      this.phase = 'settled';
      this.settledUntil = this.now + this.cfg.timing.notificationS * 1000;
      return;
    }

    const trajectory = simulateShot(outcome.launch, {
      terrain: this.terrain, wind: this.cfg.wind, start: this.ball, aimYaw: this.aimDeg * DEG,
    }, this.cfg);
    this.shot = { outcome, trajectory, startedAt: swing.t, nextEvent: 0 };
    this.phase = 'flight';
    this.pendingCard = {
      putt: this.putting,
      carryM: trajectory.carry,
      totalM: trajectory.total,
      ballSpeedMph: outcome.launch.ballSpeed / MPH,
      launchDeg: outcome.launch.launchDeg,
      spinRpm: outcome.launch.spinRpm,
      holed: trajectory.holed,
      strike: strikeText,
    };
    this.addEffect('impact', this.ball, lie, outcome.launch.ballSpeed);
  }

  private updateFlight(shot: Shot, trajectory: Trajectory): void {
    const t = (this.now - shot.startedAt) / 1000;
    for (let event = trajectory.events[shot.nextEvent]; event && event.t <= t; event = trajectory.events[++shot.nextEvent]) {
      if (event.type !== 'roll' && event.type !== 'rest' && event.type !== 'outOfBounds') {
        this.addEffect(event.type, event, event.surface, event.speed);
      }
    }
    if (t >= trajectory.duration) this.finishFlight(trajectory);
  }

  private finishFlight(trajectory: Trajectory): void {
    this.phase = 'settled';
    this.holed = trajectory.holed;
    this.ball = { ...trajectory.end };
    if (this.shot) this.shot.startedAt = this.now - trajectory.duration * 1000;
    this.settledUntil = this.now + this.cfg.timing.settleS * 1000;
  }

  private nextShot(): void {
    const whiffed = this.shot !== null && this.shot.trajectory === null;
    if (this.holed) {
      this.startIndex = (this.startIndex + 1) % this.terrain.starts.length;
      this.placeForNewHole();
      return;
    }
    if (this.terrain.resetAfterShot) this.ball = this.placeAt(this.startIndex);
    else if (!this.insideBounds(this.ball)) this.ball = this.placeAt(this.startIndex);
    this.resetForShot(!this.terrain.resetAfterShot && !whiffed);
  }

  private placeForNewHole(): void {
    this.strokes = 0;
    this.holed = false;
    this.readouts = null;
    this.ball = this.placeAt(this.startIndex);
    this.resetForShot();
  }

  private resetForShot(newLie = true): void {
    this.phase = 'address';
    this.shot = null;
    this.struckAt = null;
    this.locked = true;
    this.clubface.recentre();
    if (!newLie) return;
    this.clubId = this.suggestedClub;
    this.aimDeg = aimAtPin(this.terrain, this.ball) / DEG;
  }

  private abandonShot(): void {
    this.tracker.cancel();
    this.syncSwayPhase();
    this.notification = null;
    this.pendingCard = null;
    this.card = null;
    this.effects = [];
  }

  private placeAt(index: number): Vec3 {
    const { x, z } = this.terrain.starts[index]!;
    return { x, y: this.terrain.height(x, z) + this.cfg.physics.ballRadius, z };
  }

  private insideBounds({ x, z }: Vec3): boolean {
    const b = this.terrain.bounds;
    return x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
  }

  private shotSetup(): ShotSetup {
    return {
      club: this.clubId,
      stance: this.stance,
      lie: this.lie,
      leftHanded: this.leftHanded,
      puttScaleFt: this.puttScale,
    };
  }

  private get puttScale(): number {
    return puttScaleFt(horizontalDistance(this.ball, this.terrain.pin), this.cfg);
  }

  /**
   * Reads the on-screen clubface as this golfer sees it. Moving the club away from the body puts the
   * ball toward the heel, and a left-hander's open face turns the other way.
   */
  private faceForGolfer(face: { xMm: number; faceDeg: number }): { faceDeg: number; offsetMm: number } {
    const side = this.leftHanded ? -1 : 1;
    return { faceDeg: face.faceDeg * side, offsetMm: -face.xMm * side };
  }

  private addEffect(type: ShotEffect['type'], at: Vec3, surface: SurfaceId, speed: number): void {
    this.effects.push({
      id: this.nextId++, type, position: { x: at.x, y: at.y, z: at.z }, surface, speed,
      contact: this.shot?.outcome.contact ?? 'Good', at: this.now,
    });
  }

  // ---- What the renderer draws --------------------------------------------

  private displayedBall(): Vec3 {
    const { shot } = this;
    if (this.phase !== 'flight' || !shot?.trajectory) return this.ball;
    return positionAt(shot.trajectory, (this.now - shot.startedAt) / 1000);
  }

  private tracer(): Vec3[] {
    const { shot } = this;
    if (!shot?.trajectory || this.phase === 'address') return [];
    const t = (this.now - shot.startedAt) / 1000;
    const flown: Vec3[] = shot.trajectory.points.filter((p) => p.t <= t);
    flown.push(this.displayedBall());
    return flown;
  }

  private powerBar(): PowerBarView {
    const live = this.tracker.livePower;
    const cap = this.tracker.active && this.tracker.phase !== 'address' ? this.tracker.cap : null;
    if (!this.putting) {
      return {
        kind: 'full', cap, live, hole: null,
        ticks: [0.25, 0.5, 0.75, 1].map((at) => ({ at, label: `${at * 100}` })),
      };
    }
    const scale = this.puttScale;
    const hole = horizontalDistance(this.ball, this.terrain.pin) / FT / scale;
    return {
      kind: 'putt', cap, live, hole: hole <= 1 ? hole : null,
      ticks: [1 / 3, 2 / 3, 1].map((at) => ({ at, label: `${Math.round(at * scale)} ft` })),
    };
  }

  view(): GameView {
    const club = this.cfg.clubs[this.clubId];
    const face = this.clubface.current;
    const side = this.leftHanded ? -1 : 1;
    const { faceDeg } = this.faceForGolfer(face);
    const path = this.tracker.livePathDeg;
    const share = this.putting ? 1 : this.cfg.flight.faceShare;
    const ball = {
      id: this.player.id, color: this.player.color, position: this.displayedBall(),
      holed: this.holed && this.phase !== 'flight',
    };
    return {
      time: this.now / 1000,
      phase: this.phase === 'address' && this.tracker.active ? 'swing' : this.phase,
      terrain: this.terrain,
      putting: this.putting,
      aimDeg: this.aimDeg,
      golfer: {
        leftHanded: this.leftHanded, clubKind: club.kind, handsDeg: this.pose.handsDeg,
        ballPosition: this.shot?.trajectory ? this.shot.trajectory.points[0]! : this.ball,
      },
      activeBall: ball,
      balls: [ball],
      tracer: this.tracer(),
      wind: this.cfg.wind,
      swingPad: {
        geometry: this.pad,
        handsDeg: this.pose.handsDeg,
        handsRadius: this.pose.handsRadius,
        clubheadRadius: this.struckAt === null ? clubheadRadius(this.pose.handsRadius, this.cfg) : BALL_RADIUS,
        touching: this.tracker.active,
        locked: this.locked,
        power: this.powerBar(),
      },
      clubface: {
        kind: club.kind,
        head: this.cfg.heads[club.kind],
        ballRadiusMm: this.cfg.physics.ballRadius * 1000,
        xMm: face.xMm,
        faceDeg: face.faceDeg,
        leftHanded: this.leftHanded,
        startDeg: side * (faceDeg * share + path * (1 - share)),
        curveDeg: this.putting ? 0 : side * (faceDeg - path),
      },
      map: { expanded: this.mapExpanded },
      effects: this.effects,
    };
  }
}

function positionAt(trajectory: Trajectory, t: number): Vec3 {
  const { points } = trajectory;
  let lo = 0;
  let hi = points.length - 1;
  if (t >= points[hi]!.t) return trajectory.end;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo]!;
  const b = points[hi]!;
  const f = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
  return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f) };
}

/** Where on the club the ball was struck, so a player can learn from the shot. */
function describeStrike(impact: ImpactValues, putting: boolean): string {
  const across = Math.round(Math.abs(impact.offsetMm));
  const sideways = across === 0 ? 'centre' : `${across} mm ${impact.offsetMm > 0 ? 'toe' : 'heel'}`;
  if (putting) return sideways;
  const up = Math.round(Math.abs(impact.heightMm));
  return `${sideways}, ${up === 0 ? 'on height' : `${up} mm ${impact.heightMm > 0 ? 'high' : 'low'}`}`;
}
