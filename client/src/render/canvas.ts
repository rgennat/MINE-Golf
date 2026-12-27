export const MAX_PIXEL_RATIO = 2;

/** Sizes a canvas for the screen and returns a cleared context that draws in CSS pixels. */
export function begin2d(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; width: number; height: number } {
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

export const SURFACE_COLORS = {
  tee: '#5fae62',
  fairway: '#4c9a50',
  rough: '#2f6b38',
  deepRough: '#24532c',
  bunker: '#dcc98d',
  green: '#79c974',
  fringe: '#5cab5b',
  water: '#3b7fb8',
  path: '#a39c8c',
  outOfBounds: '#4b5a45',
} as const;
