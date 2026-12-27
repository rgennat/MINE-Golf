import type { GameView } from './api.ts';
import { SURFACE_COLORS, begin2d } from './canvas.ts';

/** Overhead map. The hole runs left to right on a wide canvas and bottom to top on a tall one. */
export function drawMap(canvas: HTMLCanvasElement, view: GameView): void {
  const { ctx, width, height } = begin2d(canvas);
  const { bounds, shapes, base, pin } = view.terrain;
  const wide = width > height;
  const across = bounds.maxX - bounds.minX;
  const along = bounds.maxZ - bounds.minZ;
  const scale = Math.min((wide ? width : height) / along, (wide ? height : width) / across);
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midZ = (bounds.minZ + bounds.maxZ) / 2;
  const place = (x: number, z: number): [number, number] =>
    wide
      ? [width / 2 - (z - midZ) * scale, height / 2 + (x - midX) * scale]
      : [width / 2 + (x - midX) * scale, height / 2 + (z - midZ) * scale];

  ctx.fillStyle = SURFACE_COLORS[base];
  ctx.fillRect(0, 0, width, height);
  for (const shape of shapes) {
    ctx.fillStyle = SURFACE_COLORS[shape.surface];
    ctx.beginPath();
    for (const [x, z] of shape.points) ctx.lineTo(...place(x, z));
    ctx.fill();
  }

  if (view.tracer.length > 1) {
    ctx.strokeStyle = view.activeBall.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const p of view.tracer) ctx.lineTo(...place(p.x, p.z));
    ctx.stroke();
  }

  const [px, py] = place(pin.x, pin.z);
  const flag = view.map.expanded ? 22 : 13;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py - flag);
  ctx.stroke();
  ctx.fillStyle = '#e2523f';
  ctx.beginPath();
  ctx.moveTo(px, py - flag);
  ctx.lineTo(px + flag * 0.6, py - flag * 0.75);
  ctx.lineTo(px, py - flag * 0.5);
  ctx.fill();

  for (const ball of view.balls) {
    ctx.fillStyle = ball.color;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(...place(ball.position.x, ball.position.z), view.map.expanded ? 7 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
