import { cloneConfig } from '@mine-golf/shared/config';
import { Game } from './game/game.ts';
import { bindKeyboard, bindSwingPad, lockPage } from './input/bindControls.ts';
import { layoutPad } from './input/padGeometry.ts';
import { createRenderer } from './render/index.ts';
import './ui/layout.css';
import './render/theme.css';
import { Hud, getRefs } from './ui/hud.ts';

const root = document.getElementById('app')!;
const ref = getRefs(root);
const padCanvas = ref<HTMLCanvasElement>('padCanvas');

const cfg = cloneConfig();
const measurePad = (leftHanded: boolean) =>
  layoutPad(padCanvas.clientWidth, padCanvas.clientHeight, leftHanded, cfg.swing.ringScale);

let pad = measurePad(false);
const game = new Game(cfg, pad);
const relayout = () => {
  pad = measurePad(game.leftHanded);
  game.setPad(pad);
};

const hud = new Hud(root, game, relayout);
relayout();
const resized = new ResizeObserver(() => {
  // A swing measured against the old layout would be wrong, so let the player start it again.
  if (padCanvas.clientWidth !== pad.width || padCanvas.clientHeight !== pad.height) game.swingCancel();
  relayout();
});
resized.observe(padCanvas);

bindSwingPad(padCanvas, game, () => pad);
bindKeyboard(game);
lockPage(game);

const renderer = createRenderer({
  scene: ref<HTMLCanvasElement>('sceneCanvas'),
  clubface: ref<HTMLCanvasElement>('clubfaceCanvas'),
  swingPad: padCanvas,
  map: ref<HTMLCanvasElement>('mapCanvas'),
});

let last = performance.now();
function frame(): void {
  // Pointer events use the performance.now() clock, so the game does too.
  const now = performance.now();
  game.update(now);
  hud.update();
  renderer.render(game.view(), Math.min((now - last) / 1000, 0.1));
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (new URLSearchParams(location.search).get('debug') === '1') {
  void import('./debug/panel.ts').then(({ openDebugPanel }) => openDebugPanel(cfg, game, relayout));
}
