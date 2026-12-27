import type { GameConfig } from '@mine-golf/shared/config';
import { DEG } from '@mine-golf/shared/math';
import { clubHeightFromHands } from '@mine-golf/shared/shot';
import type { PadGeometry } from '../render/api.ts';

/** A point on the swing pad, independent of screen size. */
export interface PolarPoint {
  /** Degrees around the golfer from 6 o'clock, positive in the backswing direction. */
  angleDeg: number;
  /** Distance from the golfer / guide ring radius. */
  radius: number;
}

/** Distance from the golfer to the ball, in guide ring radii. The clubhead travels on this larger arc. */
export const BALL_RADIUS = 1.45;
/** Drawn size of the ball on the pad, in guide ring radii. */
const BALL_SIZE = 0.075;
const POWER_BAR_PX = 46;
const GROUND_PX = 16;

/**
 * Fits the swing into the pad. The guide ring is the path of the hands, which is what the finger drags,
 * so it is made as large as possible: the clubhead's own arc may pass behind the power bar at the top.
 */
export function layoutPad(width: number, height: number, leftHanded: boolean, ringScale = 1): PadGeometry {
  const room = height - POWER_BAR_PX - GROUND_PX;
  const fitted = Math.min(room / (1.06 + BALL_RADIUS + BALL_SIZE), (width / 2 - 8) / BALL_RADIUS);
  const radius = Math.max(36, fitted * Math.min(ringScale, 1));
  const spare = room - radius * (1.06 + BALL_RADIUS + BALL_SIZE);
  return {
    width,
    height,
    centerX: width / 2,
    centerY: height - GROUND_PX - radius * (BALL_RADIUS + BALL_SIZE) - spare * 0.4,
    ringRadius: radius,
    ballRadius: BALL_RADIUS,
    ballSize: BALL_SIZE,
    leftHanded,
  };
}

/**
 * Where to draw the clubhead for a given hand position. Its height error is shown at the scale of the
 * drawn ball, so the head visibly clears the ball exactly when the swing would miss it.
 */
export function clubheadRadius(handsRadius: number, cfg: GameConfig): number {
  const ballTopMm = cfg.physics.ballRadius * 2000;
  const raised = (clubHeightFromHands(handsRadius, cfg) / ballTopMm) * BALL_SIZE * 2;
  return BALL_RADIUS + BALL_SIZE - Math.min(raised, BALL_RADIUS - 1);
}

export function toPolar(x: number, y: number, pad: PadGeometry): PolarPoint {
  const dx = (x - pad.centerX) * (pad.leftHanded ? -1 : 1);
  const dy = y - pad.centerY;
  return { angleDeg: Math.atan2(-dx, dy) / DEG, radius: Math.hypot(dx, dy) / pad.ringRadius };
}

export function fromPolar(point: PolarPoint, pad: PadGeometry): { x: number; y: number } {
  const a = point.angleDeg * DEG;
  const side = pad.leftHanded ? -1 : 1;
  return {
    x: pad.centerX - Math.sin(a) * point.radius * pad.ringRadius * side,
    y: pad.centerY + Math.cos(a) * point.radius * pad.ringRadius,
  };
}
