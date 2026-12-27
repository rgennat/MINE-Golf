import { CONFIG, type ClubId, type GameConfig, type HeadSpec, type StanceId, type SurfaceId } from './config.ts';
import { DEG, FT, YD, clamp, lerp, lerpRange } from './math.ts';

/**
 * What the clubhead was doing at impact, always described for a right-handed golfer.
 * A left-hander's swing is mirrored into this frame, and the ball flight is mirrored back out.
 */
export interface ImpactValues {
  /** 0 to 1: backswing cap x speed factor. */
  power: number;
  /** Clubhead speed near impact / the club's target speed. */
  speedRatio: number;
  /** Positive is open, pointing right of the target. */
  faceDeg: number;
  /** Where the ball meets the face. Positive is toward the toe, negative toward the heel. */
  offsetMm: number;
  /** Clubhead height above its ideal line at the ball. Positive is high (thin), negative low (fat). */
  heightMm: number;
  /** Positive is in-to-out. */
  pathDeg: number;
}

export interface ShotSetup {
  club: ClubId;
  stance: StanceId;
  lie: SurfaceId;
  leftHanded: boolean;
  /** Full-scale length of the putting power bar. Only used by the putter. */
  puttScaleFt: number;
}

export type Contact = 'Perfect' | 'Good' | 'Heel' | 'Toe' | 'Shank' | 'Thin' | 'Topped' | 'Fat' | 'Whiff';
export type Shape = 'Straight' | 'Fade' | 'Draw' | 'Slice' | 'Hook';
export type StartLine = 'Push' | 'Pull' | null;

export interface Launch {
  /** m/s */
  ballSpeed: number;
  launchDeg: number;
  /** Start line relative to the aim in world terms: positive is right. */
  startDeg: number;
  spinRpm: number;
  /** Tilt of the spin axis in world terms: positive curves right. */
  axisTiltDeg: number;
  /** The ball leaves already rolling (putts and topped shots). */
  rolling: boolean;
}

export interface ShotOutcome {
  contact: Contact;
  /** Null when the contact is announced alone (whiff, topped, shank). */
  shape: Shape | null;
  startLine: StartLine;
  headline: string;
  detail: string | null;
  /** Null for a whiff: the ball does not move, but the stroke counts. */
  launch: Launch | null;
}

export function swingPower(cap: number, speedRatio: number): number {
  return clamp(cap, 0, 1) * clamp(speedRatio, 0, 1);
}

/** Swinging well past the target speed adds no distance, but magnifies every contact error. */
export function overspeedError(speedRatio: number, cfg: GameConfig = CONFIG): number {
  const excess = Math.max(0, speedRatio - 1 - cfg.swing.overspeedTolerance);
  return Math.min(1 + excess * cfg.swing.overspeedWiden, cfg.swing.overspeedWidenMax);
}

/** The guide ring is the ideal path of the hands: inside it lifts the clubhead, outside drops it. */
export function clubHeightFromHands(handsRadius: number, cfg: GameConfig = CONFIG): number {
  return (1 - handsRadius) * cfg.swing.handsToClubMm;
}

/**
 * Whether the clubhead's outline meets the ball as it sweeps through, seen along its path.
 * The ball is a circle resting on the ground; the head covers its own width from heightMm upward.
 * The turf stops the head from passing underneath, so a low clubhead always reaches the ball.
 */
export function clubTouchesBall(
  head: HeadSpec, offsetMm: number, heightMm: number, faceToPathDeg: number, cfg: GameConfig = CONFIG,
): boolean {
  const ball = cfg.physics.ballRadius * 1000;
  const turned = Math.cos(faceToPathDeg * DEG);
  const beyondSide = Math.max(0, offsetMm - head.toeMm * turned, -offsetMm - head.heelMm * turned);
  const aboveMiddle = Math.max(0, heightMm - ball);
  return Math.hypot(beyondSide, aboveMiddle) < ball;
}

interface Strike {
  contact: Contact;
  speed: number;
  launch: number;
  spin: number;
  twistDeg: number;
}

/** Grades a strike that is already known to have touched the ball. */
function judgeStrike(offsetMm: number, heightMm: number, head: HeadSpec, cfg: GameConfig): Strike {
  const c = cfg.contact;
  const off = Math.abs(offsetMm);
  const high = Math.abs(heightMm);
  const clean = { launch: 1, spin: 1, twistDeg: 0 };
  // Past the shank line the ball slides toward the edge of the head and takes less and less of the hit.
  const lastTouch = (offsetMm > 0 ? head.toeMm : head.heelMm) + cfg.physics.ballRadius * 1000;
  const glance = lerp(1, c.glanceSpeed, clamp((off - c.shankMm) / (lastTouch - c.shankMm), 0, 1));

  if (offsetMm < -c.shankMm) {
    return { contact: 'Shank', speed: c.shankSpeed * glance, launch: c.shankLaunch, spin: c.shankSpin, twistDeg: 0 };
  }
  if (heightMm > c.toppedHeightMm) return { contact: 'Topped', speed: 1, ...clean };

  const offCentre = off > c.goodMm ? clamp((off - c.goodMm) / (c.shankMm - c.goodMm), 0, 1) : null;
  const heightLimit = heightMm < 0 ? c.fattestHeightMm : c.toppedHeightMm;
  const offHeight = high > c.goodHeightMm
    ? clamp((high - c.goodHeightMm) / (heightLimit - c.goodHeightMm), 0, 1)
    : null;

  if (offCentre === null && offHeight === null) {
    if (off <= c.perfectMm && high <= c.perfectHeightMm) return { contact: 'Perfect', speed: 1, ...clean };
    const wide = (off - c.perfectMm) / (c.goodMm - c.perfectMm);
    const tall = (high - c.perfectHeightMm) / (c.goodHeightMm - c.perfectHeightMm);
    return { contact: 'Good', speed: lerpRange(c.goodSpeed, Math.max(wide, tall)), ...clean };
  }

  const strike: Strike = { contact: 'Good', speed: 1, ...clean };
  if (offCentre !== null) {
    strike.contact = offsetMm > 0 ? 'Toe' : 'Heel';
    strike.speed *= lerpRange(c.offCentreSpeed, offCentre) * glance;
    strike.spin *= c.offCentreSpin;
    // A heel strike sends the ball curving right and a toe strike left, as gear effect does.
    strike.twistDeg = -Math.sign(offsetMm) * lerpRange(c.offCentreTwistDeg, offCentre);
  }
  if (offHeight !== null) {
    if (offHeight >= (offCentre ?? 0)) strike.contact = heightMm < 0 ? 'Fat' : 'Thin';
    if (heightMm < 0) {
      strike.speed *= lerpRange(c.fatSpeed, offHeight);
      strike.launch *= c.fatLaunch;
      strike.spin *= c.fatSpin;
    } else {
      strike.speed *= lerpRange(c.thinSpeed, offHeight);
      strike.launch *= lerpRange(c.thinLaunch, offHeight);
      strike.spin *= lerpRange(c.thinSpin, offHeight);
    }
  }
  return strike;
}

export function classifyShape(faceToPathDeg: number, cfg: GameConfig = CONFIG): Shape {
  const size = Math.abs(faceToPathDeg);
  if (size < cfg.flight.straightDeg) return 'Straight';
  if (size <= cfg.flight.curveDeg) return faceToPathDeg > 0 ? 'Fade' : 'Draw';
  return faceToPathDeg > 0 ? 'Slice' : 'Hook';
}

export function classifyStart(startDeg: number, cfg: GameConfig = CONFIG): StartLine {
  if (Math.abs(startDeg) <= cfg.flight.pushPullDeg) return null;
  return startDeg > 0 ? 'Push' : 'Pull';
}

/** Tilt of the spin axis. Lofted clubs curve less for the same face-to-path difference. */
export function axisTilt(faceToPathDeg: number, launchDeg: number, cfg: GameConfig = CONFIG): number {
  const { spinLoftFactor, curveGain, maxAxisTiltDeg } = cfg.flight;
  const loft = Math.sin(Math.max(launchDeg * spinLoftFactor, 5) * DEG);
  const tilt = Math.asin(clamp(Math.sin(faceToPathDeg * DEG) / loft, -1, 1)) / DEG;
  return clamp(tilt * curveGain, -maxAxisTiltDeg, maxAxisTiltDeg);
}

/** Ball speed that rolls a putt this far on a level green. */
export function puttSpeed(distanceM: number, cfg: GameConfig = CONFIG): number {
  return Math.sqrt(2 * cfg.surfaces.green.rollDecel * Math.max(0, distanceM));
}

export function resolveImpact(impact: ImpactValues, setup: ShotSetup, cfg: GameConfig = CONFIG): ShotOutcome {
  const side = setup.leftHanded ? -1 : 1;
  if (setup.club === 'putter') return resolvePutt(impact, setup, side, cfg);

  const club = cfg.clubs[setup.club];
  const stance = cfg.stances[setup.stance];
  const lie = cfg.surfaces[setup.lie];
  const head = cfg.heads[club.kind];
  const heightMm = impact.heightMm + stance.heightMm;

  if (!clubTouchesBall(head, impact.offsetMm, heightMm, impact.faceDeg - impact.pathDeg, cfg)) {
    return announce('Whiff', null, null, null);
  }

  const widen = overspeedError(impact.speedRatio, cfg);
  const strike = judgeStrike(impact.offsetMm * widen, heightMm * widen, head, cfg);
  const power = clamp(impact.power, 0, 1);
  const fullSpeed = club.ballSpeed * cfg.power.scale * lie.lieSpeed;

  if (strike.contact === 'Topped') {
    const c = cfg.contact;
    const ballTopMm = cfg.physics.ballRadius * 2000;
    const depth = (heightMm * widen - c.toppedHeightMm) / (ballTopMm - c.toppedHeightMm);
    const rollYd = lerp(c.toppedMinYd, lerpRange(c.toppedYd, depth), power);
    return announce('Topped', null, null, {
      ballSpeed: Math.sqrt(2 * lie.rollDecel * rollYd * YD),
      launchDeg: 0, startDeg: 0, spinRpm: 0, axisTiltDeg: 0, rolling: true,
    });
  }

  const ballSpeed = fullSpeed * Math.pow(power, cfg.power.exponent) * strike.speed;
  const launchDeg = Math.max(1, (club.launchDeg + stance.launchDeg) * strike.launch);
  const spinRpm = club.spinRpm * stance.spin * lie.lieSpin * strike.spin * Math.pow(power, cfg.power.spinExponent);

  if (strike.contact === 'Shank') {
    return announce('Shank', null, null, {
      ballSpeed, launchDeg, startDeg: side * cfg.contact.shankDeg, spinRpm, axisTiltDeg: 0, rolling: false,
    });
  }

  const faceDeg = impact.faceDeg * widen + strike.twistDeg;
  const { faceShare } = cfg.flight;
  const startDeg = faceDeg * faceShare + impact.pathDeg * (1 - faceShare);
  const faceToPath = faceDeg - impact.pathDeg;
  return announce(strike.contact, classifyShape(faceToPath, cfg), classifyStart(startDeg, cfg), {
    ballSpeed,
    launchDeg,
    startDeg: side * startDeg,
    spinRpm,
    axisTiltDeg: side * axisTilt(faceToPath, club.launchDeg, cfg),
    rolling: false,
  });
}

/**
 * Only face angle, speed and the slope decide a putt, so contact is reported but costs nothing.
 * Strike height is ignored: putts are never fat, thin or topped. Missing the ball sideways is still a whiff.
 */
function resolvePutt(impact: ImpactValues, setup: ShotSetup, side: number, cfg: GameConfig): ShotOutcome {
  if (!clubTouchesBall(cfg.heads.putter, impact.offsetMm, 0, impact.faceDeg, cfg)) {
    return announce('Whiff', null, null, null);
  }
  const contact: Contact = Math.abs(impact.offsetMm) <= cfg.contact.perfectMm ? 'Perfect' : 'Good';
  const ballSpeed = puttSpeed(clamp(impact.power, 0, 1) * setup.puttScaleFt * FT, cfg);
  return announce(contact, 'Straight', classifyStart(impact.faceDeg, cfg), {
    ballSpeed, launchDeg: 0, startDeg: side * impact.faceDeg, spinRpm: 0, axisTiltDeg: 0, rolling: true,
  });
}

function announce(contact: Contact, shape: Shape | null, startLine: StartLine, launch: Launch | null): ShotOutcome {
  let detail: string | null = null;
  if (shape !== null) {
    if (startLine === null) detail = shape;
    else detail = shape === 'Straight' ? startLine : `${startLine} ${shape}`;
  }
  return { contact, shape, startLine, headline: contact.toUpperCase(), detail, launch };
}
