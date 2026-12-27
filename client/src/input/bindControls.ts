import type { ClubfaceButton } from '../game/clubface.ts';
import type { Game } from '../game/game.ts';
import type { PadGeometry } from '../render/api.ts';
import { toPolar } from './padGeometry.ts';

/** Calls press on touch and release on lift. Each finger is tracked separately, so buttons work mid-swing. */
export function bindHold(element: HTMLElement, press: () => void, release: () => void): void {
  let pointer: number | null = null;
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    element.classList.remove('is-held');
    release();
  };
  element.addEventListener('pointerdown', (e) => {
    if (pointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    pointer = e.pointerId;
    element.setPointerCapture(e.pointerId);
    element.classList.add('is-held');
    press();
  });
  element.addEventListener('pointerup', end);
  element.addEventListener('pointercancel', end);
  element.addEventListener('lostpointercapture', end);
}

export function bindSwingPad(canvas: HTMLCanvasElement, game: Game, pad: () => PadGeometry): void {
  let pointer: number | null = null;
  let bounds = canvas.getBoundingClientRect();

  const sample = (e: PointerEvent) => ({ t: e.timeStamp, ...toPolar(e.clientX - bounds.left, e.clientY - bounds.top, pad()) });

  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    bounds = canvas.getBoundingClientRect();
    if (!game.swingStart(sample(e))) return;
    pointer = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    // Browsers only offer coalesced samples on secure pages, so over plain http this is the event alone.
    const samples = e.getCoalescedEvents?.() ?? [];
    for (const s of samples.length > 0 ? samples : [e]) game.swingMove(sample(s));
  });

  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    game.swingMove(sample(e));
    game.swingEnd();
  });

  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    game.swingCancel();
  };
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', cancel);
}

const FACE_KEYS: Record<string, ClubfaceButton> = {
  KeyQ: 'counterclockwise', KeyE: 'clockwise', KeyA: 'left', KeyD: 'right',
};
const AIM_KEYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

export function bindKeyboard(game: Game): void {
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    const face = FACE_KEYS[e.code];
    const aim = AIM_KEYS[e.code];
    if (face) game.pressFace(face);
    if (aim) game.pressAim(aim);
    if (face || aim) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    const face = FACE_KEYS[e.code];
    if (face) game.releaseFace(face);
    if (AIM_KEYS[e.code]) game.releaseAim();
  });
}

/** Stops the page scrolling, zooming or selecting, including gestures iOS ignores CSS for. */
export function lockPage(game: Game): void {
  const block = (e: Event) => { if (e.cancelable) e.preventDefault(); };
  for (const type of ['gesturestart', 'gesturechange', 'contextmenu', 'selectstart', 'dragstart']) {
    document.addEventListener(type, (e) => { if (!inScrollable(e.target)) block(e); }, { passive: false });
  }
  document.addEventListener('touchmove', (e) => { if (!inScrollable(e.target)) block(e); }, { passive: false });
  window.addEventListener('blur', () => game.releaseEverything());
  document.addEventListener('visibilitychange', () => { if (document.hidden) game.releaseEverything(); });
}

function inScrollable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.sheet, .debug') !== null;
}
