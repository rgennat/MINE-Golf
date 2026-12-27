import { CLUB_IDS, CONFIG, type ClubId, type GameConfig, type SurfaceId } from './config.ts';
import { FT, clamp, lerp } from './math.ts';

export interface SwaySize { positionMm: number; rotationDeg: number }

export function swayForClub(club: ClubId, cfg: GameConfig = CONFIG): SwaySize {
  const { anchors, putter, positionScale, rotationScale } = cfg.sway;
  const size = club === 'putter' ? putter : interpolateSway(cfg.clubs[club].lengthIn, anchors);
  return { positionMm: size.positionMm * positionScale, rotationDeg: size.rotationDeg * rotationScale };
}

function interpolateSway(lengthIn: number, anchors: GameConfig['sway']['anchors']): SwaySize {
  const sorted = [...anchors].sort((a, b) => a.lengthIn - b.lengthIn);
  const upper = sorted.find((a) => a.lengthIn >= lengthIn) ?? sorted[sorted.length - 1]!;
  const lower = [...sorted].reverse().find((a) => a.lengthIn <= lengthIn) ?? sorted[0]!;
  const span = upper.lengthIn - lower.lengthIn;
  const t = span > 0 ? (lengthIn - lower.lengthIn) / span : 0;
  return {
    positionMm: lerp(lower.positionMm, upper.positionMm, t),
    rotationDeg: lerp(lower.rotationDeg, upper.rotationDeg, t),
  };
}

/** Target clubhead speed in degrees per second around the golfer. */
export function targetSwingSpeed(club: ClubId, cfg: GameConfig = CONFIG): number {
  const { targetSpeed, targetSpeedScale } = cfg.swing;
  if (club === 'putter') return targetSpeed.putter * targetSpeedScale;
  const { lengthIn } = cfg.clubs[club];
  const iron = cfg.clubs.iron7.lengthIn;
  const speed = lengthIn >= iron
    ? lerp(targetSpeed.iron7, targetSpeed.driver, clamp((lengthIn - iron) / (cfg.clubs.driver.lengthIn - iron), 0, 1))
    : lerp(targetSpeed.wedge, targetSpeed.iron7, clamp((lengthIn - cfg.clubs.pw.lengthIn) / (iron - cfg.clubs.pw.lengthIn), 0, 1));
  return speed * targetSpeedScale;
}

export function suggestClub(distanceYd: number, lie: SurfaceId, cfg: GameConfig = CONFIG): ClubId {
  if (lie === 'green') return 'putter';
  const reach = (id: ClubId) => cfg.clubs[id].carryYd * cfg.surfaces[lie].lieSpeed;
  const full = CLUB_IDS.filter((id) => id !== 'putter');
  return full.reduce((best, id) =>
    Math.abs(reach(id) - distanceYd) < Math.abs(reach(best) - distanceYd) ? id : best);
}

/** Full-scale length of the putting power bar for a hole this far away. */
export function puttScaleFt(distanceM: number, cfg: GameConfig = CONFIG): number {
  const wanted = (distanceM / FT) * cfg.power.puttHeadroom;
  const scales = cfg.power.puttScalesFt;
  return scales.find((s) => s >= wanted) ?? scales[scales.length - 1]!;
}
