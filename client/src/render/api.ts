/**
 * The only link between gameplay and visuals.
 *
 * Gameplay builds one GameView per frame and calls GameRenderer.render(view). The renderer draws it
 * and hands nothing back. To replace the visuals, keep this file and rewrite the rest of the folder:
 * index.ts must export createRenderer, and theme.css styles the HTML controls (class names are listed
 * at the top of that file).
 *
 * Units: metres, degrees and seconds. World axes: x right, y up, -z downrange.
 */
import type { ClubKind, HeadSpec, SurfaceId } from '@mine-golf/shared/config';
import type { Vec3 } from '@mine-golf/shared/math';
import type { Contact } from '@mine-golf/shared/shot';
import type { Terrain } from '@mine-golf/shared/terrain';

/** Canvases laid out by the page. The renderer owns their contexts and backing-store size. */
export interface RenderSurfaces {
  scene: HTMLCanvasElement;
  clubface: HTMLCanvasElement;
  swingPad: HTMLCanvasElement;
  map: HTMLCanvasElement;
}

/** Where the swing is measured, in CSS pixels inside the swing pad. Draw to this; never recompute it. */
export interface PadGeometry {
  readonly width: number;
  readonly height: number;
  readonly centerX: number;
  readonly centerY: number;
  /** The guide ring: the ideal path of the golfer's hands, which the finger drags. */
  readonly ringRadius: number;
  /** Distance from the centre to the ball at 6 o'clock / ring radius. */
  readonly ballRadius: number;
  /** Radius to draw the ball at / ring radius. */
  readonly ballSize: number;
  /** When true the backswing runs counterclockwise. */
  readonly leftHanded: boolean;
}

export type ViewPhase = 'address' | 'swing' | 'flight' | 'settled';

export interface PowerBarView {
  readonly kind: 'full' | 'putt';
  /** Hollow marker, 0 to 1. Null before a backswing. */
  readonly cap: number | null;
  /** Solid marker, 0 to 1. */
  readonly live: number;
  readonly ticks: readonly { readonly at: number; readonly label: string }[];
  /** Marker at the hole's distance on the putting bar, 0 to 1. */
  readonly hole: number | null;
}

export interface SwingPadView {
  readonly geometry: PadGeometry;
  /** Angle of the hands around the golfer from 6 o'clock, positive in the backswing direction. */
  readonly handsDeg: number;
  /** Distance of the hands from the centre / ring radius. 1 is exactly on the ring. */
  readonly handsRadius: number;
  /** Distance of the clubhead's sole from the centre / ring radius. It follows from the hands. */
  readonly clubheadRadius: number;
  readonly touching: boolean;
  readonly locked: boolean;
  readonly power: PowerBarView;
}

export interface ClubfaceView {
  readonly kind: ClubKind;
  /** Clubhead outline from the sweet spot. Draw to scale: this is what decides whether it hits the ball. */
  readonly head: Readonly<HeadSpec>;
  readonly ballRadiusMm: number;
  /** Clubhead position across the ball, mm. Positive is right on screen. */
  readonly xMm: number;
  /** Positive is clockwise on screen. */
  readonly faceDeg: number;
  /** The heel is on the left for a right-hander and on the right for a left-hander. */
  readonly leftHanded: boolean;
  /** Projected start line and curve, positive to the right. */
  readonly startDeg: number;
  readonly curveDeg: number;
}

export interface BallView {
  readonly id: string;
  readonly color: string;
  readonly position: Readonly<Vec3>;
  readonly holed: boolean;
}

export interface GolferView {
  readonly leftHanded: boolean;
  readonly clubKind: ClubKind;
  /** Angle of the hands around the golfer, as on the swing pad. */
  readonly handsDeg: number;
  /** Where the golfer stands: the ball's position when the shot began. */
  readonly ballPosition: Readonly<Vec3>;
}

export interface ShotEffect {
  /** Goes up by one for each new effect, so it can be played once. */
  readonly id: number;
  readonly type: 'impact' | 'bounce' | 'flagstick' | 'lipOut' | 'splash' | 'holed';
  readonly position: Readonly<Vec3>;
  readonly surface: SurfaceId;
  readonly contact: Contact;
  /** m/s */
  readonly speed: number;
}

export interface GameView {
  readonly time: number;
  readonly phase: ViewPhase;
  readonly terrain: Readonly<Terrain>;
  readonly putting: boolean;
  /** Direction the player is aiming, degrees to the right of downrange. */
  readonly aimDeg: number;
  readonly golfer: GolferView;
  readonly activeBall: BallView;
  readonly balls: readonly BallView[];
  /** Path flown so far, oldest first. Empty unless a shot is in progress or has just finished. */
  readonly tracer: readonly Readonly<Vec3>[];
  readonly wind: { readonly speedMph: number; readonly directionDeg: number };
  readonly swingPad: SwingPadView;
  readonly clubface: ClubfaceView;
  readonly map: { readonly expanded: boolean };
  readonly effects: readonly ShotEffect[];
}

export interface GameRenderer {
  render(view: GameView, dtSeconds: number): void;
  dispose(): void;
}

export type CreateRenderer = (surfaces: RenderSurfaces) => GameRenderer;
