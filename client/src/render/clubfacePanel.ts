import type { ClubfaceView } from './api.ts';
import { begin2d } from './canvas.ts';

const RAD = Math.PI / 180;

/** Top-down clubface and ball, drawn to the same scale so the picture matches what will be struck. */
export function drawClubface(canvas: HTMLCanvasElement, view: ClubfaceView): void {
  const { ctx, width, height } = begin2d(canvas);
  const scale = Math.min(width / 130, height / 165);
  const ballR = view.ballRadiusMm * scale;
  const cx = width / 2;
  const ballY = height * 0.52;

  ctx.save();
  ctx.translate(cx, ballY);

  ctx.strokeStyle = '#ffffff30';
  ctx.setLineDash([3, 5]);
  line(ctx, 0, height, 0, -height);
  ctx.setLineDash([]);

  const reach = ballY - 4;
  const start = view.startDeg * 2 * RAD;
  const bend = view.curveDeg * 0.028 * reach;
  ctx.strokeStyle = '#ff6a4db0';
  ctx.lineWidth = Math.max(4, ballR * 0.5);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(Math.sin(start) * reach * 0.6, -reach * 0.6, Math.sin(start) * reach + bend, -reach);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  circle(ctx, 0, 0, ballR);

  ctx.translate(view.xMm * scale, ballR + 3);
  ctx.rotate(view.faceDeg * RAD);
  const heel = (view.leftHanded ? 1 : -1) * view.head.heelMm * scale;
  const toe = (view.leftHanded ? -1 : 1) * view.head.toeMm * scale;
  const depth = (view.kind === 'wood' ? 62 : view.kind === 'hybrid' ? 40 : 20) * scale;
  ctx.fillStyle = '#d5dde2';
  ctx.beginPath();
  ctx.moveTo(heel, 0);
  ctx.lineTo(toe, 0);
  ctx.quadraticCurveTo(toe * 1.02, depth, toe * 0.25, depth);
  ctx.quadraticCurveTo(heel * 0.7, depth, heel, depth * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#55626b';
  circle(ctx, heel * 0.86, 5 * scale, 6 * scale);

  ctx.strokeStyle = '#e2523f';
  ctx.lineWidth = 3;
  line(ctx, -10 * scale, 2, 10 * scale, 2);
  ctx.strokeStyle = '#10231b';
  ctx.lineWidth = 2;
  line(ctx, 0, 0, 0, Math.min(depth, 14 * scale));
  ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
