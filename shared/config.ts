/**
 * Every tunable number in the game. The debug panel (?debug=1) edits a live copy of this object
 * and exports JSON with the same shape, so tuned values can be pasted straight back in here.
 */

export type ClubId =
  | 'driver' | 'wood3' | 'hybrid'
  | 'iron5' | 'iron6' | 'iron7' | 'iron8' | 'iron9'
  | 'pw' | 'gw' | 'sw' | 'lw'
  | 'putter';

export type ClubKind = 'wood' | 'hybrid' | 'iron' | 'wedge' | 'putter';

export interface ClubSpec {
  name: string;
  short: string;
  kind: ClubKind;
  lengthIn: number;
  /** Full, perfect shot at sea level with no wind. Zero for the putter. */
  carryYd: number;
  launchDeg: number;
  spinRpm: number;
  /** Ball speed (m/s) solved so the simulated carry matches carryYd. */
  ballSpeed: number;
}

export type SurfaceId =
  | 'tee' | 'fairway' | 'rough' | 'deepRough' | 'bunker'
  | 'green' | 'fringe' | 'water' | 'path' | 'outOfBounds';

export interface SurfaceSpec {
  name: string;
  /** Multiplier on the speed-dependent restitution curve. */
  bounce: number;
  /** Coulomb friction while the ball is skidding or bouncing. */
  friction: number;
  /** Rolling deceleration on level ground, m/s^2. */
  rollDecel: number;
  /** How much the ground gives on landing, which kills forward speed. */
  softness: number;
  /** Effect of hitting from this lie. */
  lieSpeed: number;
  lieSpin: number;
}

export interface HeadSpec {
  heelMm: number;
  toeMm: number;
}

export type StanceId = 'back' | 'middle' | 'forward';

export interface StanceSpec {
  name: string;
  launchDeg: number;
  /** Raises (thinner) or lowers (fatter) the clubhead at the ball. */
  heightMm: number;
  spin: number;
}

export interface SwayAnchor {
  lengthIn: number;
  positionMm: number;
  rotationDeg: number;
}

export const CONFIG = {
  clubs: {
    driver: { name: 'Driver', short: 'D', kind: 'wood', lengthIn: 45.5, carryYd: 250, launchDeg: 12.0, spinRpm: 2600, ballSpeed: 71.80 },
    wood3: { name: '3 wood', short: '3W', kind: 'wood', lengthIn: 43, carryYd: 228, launchDeg: 12.0, spinRpm: 3500, ballSpeed: 65.63 },
    hybrid: { name: 'Hybrid', short: 'H', kind: 'hybrid', lengthIn: 40.5, carryYd: 205, launchDeg: 13.5, spinRpm: 4400, ballSpeed: 59.98 },
    iron5: { name: '5 iron', short: '5', kind: 'iron', lengthIn: 38, carryYd: 185, launchDeg: 14.5, spinRpm: 5200, ballSpeed: 55.66 },
    iron6: { name: '6 iron', short: '6', kind: 'iron', lengthIn: 37.5, carryYd: 172, launchDeg: 16.0, spinRpm: 5900, ballSpeed: 53.08 },
    iron7: { name: '7 iron', short: '7', kind: 'iron', lengthIn: 37, carryYd: 160, launchDeg: 18.0, spinRpm: 6800, ballSpeed: 50.95 },
    iron8: { name: '8 iron', short: '8', kind: 'iron', lengthIn: 36.5, carryYd: 148, launchDeg: 20.0, spinRpm: 7700, ballSpeed: 48.73 },
    iron9: { name: '9 iron', short: '9', kind: 'iron', lengthIn: 36, carryYd: 135, launchDeg: 22.5, spinRpm: 8400, ballSpeed: 45.97 },
    pw: { name: 'Pitching wedge', short: 'PW', kind: 'wedge', lengthIn: 35.75, carryYd: 122, launchDeg: 25.0, spinRpm: 9100, ballSpeed: 43.14 },
    gw: { name: 'Gap wedge', short: 'GW', kind: 'wedge', lengthIn: 35.5, carryYd: 108, launchDeg: 27.0, spinRpm: 9500, ballSpeed: 39.64 },
    sw: { name: 'Sand wedge', short: 'SW', kind: 'wedge', lengthIn: 35.25, carryYd: 92, launchDeg: 30.0, spinRpm: 10000, ballSpeed: 35.59 },
    lw: { name: 'Lob wedge', short: 'LW', kind: 'wedge', lengthIn: 35, carryYd: 75, launchDeg: 32.0, spinRpm: 10000, ballSpeed: 30.95 },
    putter: { name: 'Putter', short: 'PT', kind: 'putter', lengthIn: 34, carryYd: 0, launchDeg: 0, spinRpm: 0, ballSpeed: 0 },
  } as Record<ClubId, ClubSpec>,

  sway: {
    /** Clubs between two anchors are interpolated by length. The putter has its own values. */
    anchors: [
      { lengthIn: 45.5, positionMm: 14, rotationDeg: 5.0 },
      { lengthIn: 37, positionMm: 9, rotationDeg: 3.5 },
      { lengthIn: 35.75, positionMm: 6, rotationDeg: 2.5 },
    ] as SwayAnchor[],
    putter: { positionMm: 1.5, rotationDeg: 0.6 },
    positionScale: 1,
    rotationScale: 1,
    driftSpeed: 1,
    wobbleSpeed: 1,
    /** Wobble amplitude as a share of the club's sway size. */
    wobbleShare: 0.3,
    /** Seconds for one cycle of the main drift and wobble waves. */
    driftPeriodS: 8,
    wobblePeriodS: 1.5,
    phase: {
      address: { drift: 1, wobble: 1 },
      backswing: { drift: 0.2, wobble: 0.6 },
      downswing: { drift: 0.1, wobble: 0.25 },
    },
    /** How quickly wobble size settles to a new phase, seconds. */
    phaseBlendS: 0.12,
  },

  buttons: {
    nudgeMm: 0.8,
    nudgeDeg: 0.3,
    holdDelayS: 0.16,
    holdMmPerS: 20,
    holdDegPerS: 7,
    downswingRate: 0.4,
    maxOffsetMm: 95,
    maxFaceDeg: 25,
    aimNudgeDeg: 0.5,
    aimHoldDegPerS: 14,
    puttAimNudgeDeg: 0.2,
    puttAimHoldDegPerS: 5,
  },

  swing: {
    fullBackswingDeg: 240,
    maxBackswingDeg: 320,
    minBackswingDeg: 12,
    /** Backswing starts once the finger has moved this far. */
    startDeg: 3,
    /** Movement back towards the ball that counts as starting the downswing. */
    reverseDeg: 5,
    /** Touch must land this close to the hands or the club below them, in guide ring radii. */
    grabRadius: 0.5,
    /** The guide ring is the path of the hands. Moving them in or out by one ring radius lifts or drops the clubhead this far. */
    handsToClubMm: 100,
    ringScale: 1,
    /** Lifting the finger with less than this left still completes the swing. */
    commitDeg: 45,
    commitMinDegPerS: 120,
    speedWindowDeg: 40,
    pathWindowDeg: 30,
    pathGain: 0.6,
    maxPathDeg: 6,
    /** Clubhead angular speed for full power, degrees per second around the golfer. */
    targetSpeed: { driver: 800, iron7: 680, wedge: 600, putter: 200 },
    targetSpeedScale: 1,
    overspeedTolerance: 0.15,
    /** Extra contact error per unit of speed ratio beyond the tolerance. */
    overspeedWiden: 2.5,
    overspeedWidenMax: 2,
  },

  power: {
    /** Multiplies ball speed for every full-swing club. Leave at 1 to match the carry table. */
    scale: 1,
    /** Ball speed = full speed x power^exponent. 0.62 keeps carry close to proportional to power. */
    exponent: 0.62,
    spinExponent: 0.5,
    /** The putting bar uses the first of these at or above hole distance x headroom. */
    puttScalesFt: [15, 30, 60, 100, 150],
    puttHeadroom: 1.3,
  },

  /**
   * Clubhead width measured from the sweet spot. The heel side includes the hosel. A whiff is decided
   * only by whether the head, at this size, touches the ball.
   */
  heads: {
    wood: { heelMm: 36, toeMm: 60 },
    hybrid: { heelMm: 35, toeMm: 48 },
    iron: { heelMm: 35, toeMm: 42 },
    wedge: { heelMm: 35, toeMm: 42 },
    putter: { heelMm: 50, toeMm: 50 },
  } as Record<ClubKind, HeadSpec>,

  contact: {
    perfectMm: 4,
    goodMm: 10,
    shankMm: 22,
    /** Clubhead height error at impact. Low is fat and high is thin. */
    perfectHeightMm: 2.5,
    goodHeightMm: 10,
    /** The leading edge has passed the ball's middle, so the ball is struck near the top. */
    toppedHeightMm: 22,
    fattestHeightMm: 35,
    goodSpeed: [0.99, 0.95],
    offCentreSpeed: [0.92, 0.8],
    offCentreTwistDeg: [1, 4],
    /** Share of speed left when only the last sliver of the heel or toe brushes the ball. */
    glanceSpeed: 0.15,
    offCentreSpin: 0.9,
    thinSpeed: [0.97, 0.88],
    thinLaunch: [0.55, 0.25],
    thinSpin: [0.5, 0.25],
    fatSpeed: [0.75, 0.3],
    fatLaunch: 0.9,
    fatSpin: 0.5,
    shankSpeed: 0.35,
    shankLaunch: 0.4,
    shankSpin: 0.3,
    shankDeg: 45,
    /** Roll at full power, from barely topped to the thinnest touch. Softer swings fall toward the minimum. */
    toppedYd: [27, 7],
    toppedMinYd: 6,
  },

  flight: {
    faceShare: 0.8,
    straightDeg: 1.5,
    curveDeg: 5,
    pushPullDeg: 3,
    /** Spin axis tilt = asin(sin(face to path) / sin(launch x spinLoftFactor)) x curveGain. */
    spinLoftFactor: 1.25,
    curveGain: 0.8,
    maxAxisTiltDeg: 45,
  },

  stances: {
    back: { name: 'Back', launchDeg: -3, heightMm: 3, spin: 0.92 },
    middle: { name: 'Middle', launchDeg: 0, heightMm: 0, spin: 1 },
    forward: { name: 'Forward', launchDeg: 3, heightMm: -3, spin: 1.05 },
  } as Record<StanceId, StanceSpec>,

  physics: {
    stepHz: 240,
    sampleEvery: 4,
    maxSeconds: 60,
    gravity: 9.81,
    airDensity: 1.225,
    ballMass: 0.04593,
    ballRadius: 0.02135,
    dragBase: 0.25,
    dragSpin: 0.22,
    liftScale: 0.54,
    liftExponent: 0.4,
    liftMax: 0.34,
    spinDecayS: 24,
    windExponent: 0.15,
    windRefHeight: 10,
    /** Below this upward speed after a bounce the ball stays on the ground, m/s. */
    settleSpeed: 0.35,
    maxLandingTiltDeg: 26,
    stopSpeed: 0.03,
  },

  hole: {
    radius: 0.054,
    maxCaptureSpeed: 1.6,
    flagCaptureSpeed: 3,
    lipSpeedKeep: 0.65,
    lipDeflectDeg: 65,
    flagRadius: 0.0095,
    flagHeight: 2.13,
    flagBounce: 0.3,
  },

  /** Green roll-out: 0.549 m/s^2 is a stimpmeter reading of 10. */
  surfaces: {
    tee: { name: 'Tee', bounce: 1, friction: 0.45, rollDecel: 1.5, softness: 1, lieSpeed: 1, lieSpin: 1 },
    fairway: { name: 'Fairway', bounce: 1, friction: 0.45, rollDecel: 1.5, softness: 1, lieSpeed: 1, lieSpin: 1 },
    rough: { name: 'Rough', bounce: 0.75, friction: 0.55, rollDecel: 3.2, softness: 1.1, lieSpeed: 0.9, lieSpin: 0.7 },
    deepRough: { name: 'Deep rough', bounce: 0.5, friction: 0.65, rollDecel: 6, softness: 1.2, lieSpeed: 0.72, lieSpin: 0.5 },
    bunker: { name: 'Bunker', bounce: 0.25, friction: 0.8, rollDecel: 7, softness: 1.3, lieSpeed: 0.75, lieSpin: 0.8 },
    green: { name: 'Green', bounce: 0.9, friction: 0.4, rollDecel: 0.549, softness: 1, lieSpeed: 1, lieSpin: 1 },
    fringe: { name: 'Fringe', bounce: 0.95, friction: 0.42, rollDecel: 1.0, softness: 1, lieSpeed: 1, lieSpin: 0.95 },
    water: { name: 'Water', bounce: 0, friction: 1, rollDecel: 20, softness: 1, lieSpeed: 0, lieSpin: 0 },
    path: { name: 'Path', bounce: 1.6, friction: 0.35, rollDecel: 0.8, softness: 0, lieSpeed: 0.95, lieSpin: 0.9 },
    outOfBounds: { name: 'Out of bounds', bounce: 0.75, friction: 0.55, rollDecel: 3.2, softness: 1.1, lieSpeed: 0.9, lieSpin: 0.7 },
  } as Record<SurfaceId, SurfaceSpec>,

  wind: { speedMph: 0, directionDeg: 90 },

  timing: {
    notificationS: 1.5,
    settleS: 2.4,
    cardS: 6,
  },
};

export type GameConfig = typeof CONFIG;

export const CLUB_IDS = Object.keys(CONFIG.clubs) as ClubId[];

export function cloneConfig(source: GameConfig = CONFIG): GameConfig {
  return JSON.parse(JSON.stringify(source)) as GameConfig;
}
