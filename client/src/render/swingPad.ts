import type { PowerBarView, SwingPadView } from './api.ts';
import { begin2d } from './canvas.ts';

const RAD = Math.PI / 180;

export function drawSwingPad(canvas: HTMLCanvasElement, view: SwingPadView): void {
  const { ctx, width } = begin2d(canvas);
  const g = view.geometry;
  const R = g.ringRadius;
  const side = g.leftHanded ? -1 : 1;
  const at = (deg: number, radius: number) => ({
    x: g.centerX - Math.sin(deg * RAD) * radius * R * side,
    y: g.centerY + Math.cos(deg * RAD) * radius * R,
  });

  ctx.strokeStyle = view.touching ? '#ffd34d' : '#ffd34d99';
  ctx.lineWidth = 3;
  ring(ctx, g.centerX, g.centerY, R);
  ctx.strokeStyle = '#ffffff1c';
  ctx.lineWidth = 1;
  ring(ctx, g.centerX, g.centerY, R * g.ballRadius);

  const ground = g.centerY + R * (g.ballRadius + g.ballSize);
  ctx.strokeStyle = '#ffffff40';
  ctx.lineWidth = 2;
  segment(ctx, g.centerX - R * 0.75, ground, g.centerX + R * 0.75, ground);

  ctx.fillStyle = '#8fa396';
  dot(ctx, g.centerX, g.centerY - R * 0.62, R * 0.15);
  ctx.beginPath();
  ctx.roundRect(g.centerX - R * 0.2, g.centerY - R * 0.43, R * 0.4, R * 0.75, R * 0.12);
  ctx.fill();
  for (const leg of [-1, 1]) {
    ctx.beginPath();
    ctx.roundRect(g.centerX + leg * R * 0.11 - R * 0.08, g.centerY + R * 0.2, R * 0.16, R * 1.0, R * 0.07);
    ctx.fill();
  }

  ctx.fillStyle = '#fff';
  dot(ctx, g.centerX, g.centerY + R * g.ballRadius, Math.max(4, R * g.ballSize));

  const hands = at(view.handsDeg, view.handsRadius);
  const head = at(view.handsDeg, view.clubheadRadius);
  ctx.strokeStyle = '#b9c9bf';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(5, R * 0.09);
  for (const shoulder of [-1, 1]) {
    segment(ctx, g.centerX + shoulder * R * 0.15, g.centerY - R * 0.33, hands.x, hands.y);
  }
  ctx.strokeStyle = '#e8eef0';
  ctx.lineWidth = 3;
  segment(ctx, hands.x, hands.y, head.x, head.y);

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(view.handsDeg * RAD * side);
  ctx.fillStyle = '#f4f7f8';
  ctx.beginPath();
  ctx.roundRect(-side * R * 0.02 - (side > 0 ? 0 : R * 0.12), -R * 0.13, R * 0.12, R * 0.13, 3);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#ffd34d';
  dot(ctx, hands.x, hands.y, Math.max(8, R * 0.11));
  ctx.lineCap = 'butt';

  drawPowerBar(ctx, view.power, width);
}

function drawPowerBar(ctx: CanvasRenderingContext2D, power: PowerBarView, width: number): void {
  const w = Math.min(width - 40, 380);
  const x = (width - w) / 2;
  const y = 9;
  const h = 11;
  const fill = ctx.createLinearGradient(x, 0, x + w, 0);
  if (power.kind === 'putt') {
    fill.addColorStop(0, '#d9f2e3');
    fill.addColorStop(1, '#3f9bd1');
  } else {
    fill.addColorStop(0, '#3a6fd8');
    fill.addColorStop(0.4, '#4fd483');
    fill.addColorStop(0.75, '#ffd34d');
    fill.addColorStop(1, '#e2523f');
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();

  ctx.font = '600 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const tick of power.ticks) {
    ctx.fillStyle = '#0007';
    ctx.fillRect(x + tick.at * w - 1, y, 1.5, h);
    ctx.fillStyle = '#d5e2d9';
    ctx.fillText(tick.label, Math.min(x + tick.at * w, width - 18), y + h + 21);
  }
  if (power.hole !== null) {
    const hx = x + power.hole * w;
    ctx.fillStyle = '#e2523f';
    ctx.fillRect(hx - 1.5, y - 7, 3, h + 9);
    ctx.beginPath();
    ctx.moveTo(hx, y - 8);
    ctx.lineTo(hx + 11, y - 4);
    ctx.lineTo(hx, y);
    ctx.fill();
  }
  if (power.cap !== null) marker(ctx, x + power.cap * w, y + h + 1, false);
  marker(ctx, x + power.live * w, y + h + 1, true);
}

function marker(ctx: CanvasRenderingContext2D, x: number, y: number, solid: boolean): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 7, y + 11);
  ctx.lineTo(x - 7, y + 11);
  ctx.closePath();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  if (solid) ctx.fill();
  ctx.stroke();
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function segment(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
