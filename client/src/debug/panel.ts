import { CONFIG, cloneConfig, type GameConfig } from '@mine-golf/shared/config';
import type { Game } from '../game/game.ts';
import './panel.css';

interface Slider {
  label: string;
  min: number;
  max: number;
  step: number;
  get(cfg: GameConfig): number;
  set(cfg: GameConfig, value: number): void;
}

const slider = (
  label: string, min: number, max: number, step: number,
  get: (cfg: GameConfig) => number, set: (cfg: GameConfig, value: number) => void,
): Slider => ({ label, min, max, step, get, set });

const GROUPS: { title: string; sliders: Slider[] }[] = [
  {
    title: 'Sway',
    sliders: [
      slider('Position size, x', 0, 2.5, 0.05, (c) => c.sway.positionScale, (c, v) => { c.sway.positionScale = v; }),
      slider('Rotation size, x', 0, 2.5, 0.05, (c) => c.sway.rotationScale, (c, v) => { c.sway.rotationScale = v; }),
      slider('Drift speed, x', 0.1, 3, 0.05, (c) => c.sway.driftSpeed, (c, v) => { c.sway.driftSpeed = v; }),
      slider('Wobble speed, x', 0.1, 3, 0.05, (c) => c.sway.wobbleSpeed, (c, v) => { c.sway.wobbleSpeed = v; }),
      slider('Wobble size, share of sway', 0.05, 1, 0.05, (c) => c.sway.wobbleShare, (c, v) => { c.sway.wobbleShare = v; }),
    ],
  },
  {
    title: 'Contact tolerances',
    sliders: [
      slider('Perfect, mm off centre', 1, 10, 0.5, (c) => c.contact.perfectMm, (c, v) => { c.contact.perfectMm = v; }),
      slider('Good, mm off centre', 4, 20, 0.5, (c) => c.contact.goodMm, (c, v) => { c.contact.goodMm = v; }),
      slider('Shank starts, mm to heel', 12, 34, 0.5, (c) => c.contact.shankMm, (c, v) => { c.contact.shankMm = v; }),
      slider('Perfect, mm of height', 1, 10, 0.5, (c) => c.contact.perfectHeightMm, (c, v) => { c.contact.perfectHeightMm = v; }),
      slider('Good, mm of height', 4, 20, 0.5, (c) => c.contact.goodHeightMm, (c, v) => { c.contact.goodHeightMm = v; }),
      slider('Topped starts, mm high', 12, 40, 0.5, (c) => c.contact.toppedHeightMm, (c, v) => { c.contact.toppedHeightMm = v; }),
      slider('Worst fat, mm low', 15, 60, 1, (c) => c.contact.fattestHeightMm, (c, v) => { c.contact.fattestHeightMm = v; }),
      slider('Club height per ring radius of hand error, mm', 40, 200, 5, (c) => c.swing.handsToClubMm, (c, v) => { c.swing.handsToClubMm = v; }),
      slider('Iron and wedge toe width, mm', 30, 70, 1, (c) => c.heads.iron.toeMm, (c, v) => { c.heads.iron.toeMm = v; c.heads.wedge.toeMm = v; }),
      slider('Wood toe width, mm', 40, 90, 1, (c) => c.heads.wood.toeMm, (c, v) => { c.heads.wood.toeMm = v; }),
    ],
  },
  {
    title: 'Power',
    sliders: [
      slider('Full power backswing, degrees', 150, 300, 5, (c) => c.swing.fullBackswingDeg, (c, v) => { c.swing.fullBackswingDeg = v; }),
      slider('Ball speed, x', 0.7, 1.3, 0.01, (c) => c.power.scale, (c, v) => { c.power.scale = v; }),
      slider('Power curve exponent', 0.4, 1.2, 0.02, (c) => c.power.exponent, (c, v) => { c.power.exponent = v; }),
    ],
  },
  {
    title: 'Swing speed',
    sliders: [
      slider('All clubs, x', 0.4, 2, 0.05, (c) => c.swing.targetSpeedScale, (c, v) => { c.swing.targetSpeedScale = v; }),
      slider('Driver target, degrees per second', 300, 1600, 20, (c) => c.swing.targetSpeed.driver, (c, v) => { c.swing.targetSpeed.driver = v; }),
      slider('7 iron target, degrees per second', 300, 1600, 20, (c) => c.swing.targetSpeed.iron7, (c, v) => { c.swing.targetSpeed.iron7 = v; }),
      slider('Wedge target, degrees per second', 300, 1600, 20, (c) => c.swing.targetSpeed.wedge, (c, v) => { c.swing.targetSpeed.wedge = v; }),
      slider('Putter target, degrees per second', 60, 800, 10, (c) => c.swing.targetSpeed.putter, (c, v) => { c.swing.targetSpeed.putter = v; }),
      slider('Free overspeed, share', 0, 0.6, 0.01, (c) => c.swing.overspeedTolerance, (c, v) => { c.swing.overspeedTolerance = v; }),
      slider('Overspeed error growth', 0, 8, 0.1, (c) => c.swing.overspeedWiden, (c, v) => { c.swing.overspeedWiden = v; }),
    ],
  },
  {
    title: 'Feel',
    sliders: [
      slider('Guide ring size, x', 0.6, 1, 0.02, (c) => c.swing.ringScale, (c, v) => { c.swing.ringScale = v; }),
      slider('Path sensitivity, x', 0, 2, 0.05, (c) => c.swing.pathGain, (c, v) => { c.swing.pathGain = v; }),
      slider('Curve, x', 0, 2, 0.05, (c) => c.flight.curveGain, (c, v) => { c.flight.curveGain = v; }),
      slider('Button move speed, mm per second', 4, 50, 1, (c) => c.buttons.holdMmPerS, (c, v) => { c.buttons.holdMmPerS = v; }),
      slider('Button turn speed, degrees per second', 1, 20, 0.5, (c) => c.buttons.holdDegPerS, (c, v) => { c.buttons.holdDegPerS = v; }),
    ],
  },
  {
    title: 'Wind',
    sliders: [
      slider('Speed, mph', 0, 30, 1, (c) => c.wind.speedMph, (c, v) => { c.wind.speedMph = v; }),
      slider('Blowing toward, degrees right of target', 0, 355, 5, (c) => c.wind.directionDeg, (c, v) => { c.wind.directionDeg = v; }),
    ],
  },
];

/** The parts of the config these sliders cover, in the same shape as shared/config.ts. */
export function tunedValues(cfg: GameConfig) {
  const { sway, contact, heads, power, swing, buttons, flight, wind } = cfg;
  return { sway, contact, heads, power, swing, buttons, flight, wind };
}

export function openDebugPanel(cfg: GameConfig, game: Game, onChange: () => void): void {
  const panel = document.createElement('details');
  panel.className = 'debug';
  panel.open = true;
  panel.innerHTML = `
    <summary>Tuning</summary>
    <div class="debug-actions">
      <button type="button" data-action="copy">Copy JSON</button>
      <button type="button" data-action="reset">Reset</button>
      <output role="status"></output>
    </div>
    <textarea readonly hidden rows="6" aria-label="Tuning values as JSON"></textarea>
    <div class="debug-groups"></div>`;
  const status = panel.querySelector('output')!;
  const manual = panel.querySelector('textarea')!;
  const refreshers: (() => void)[] = [];

  for (const group of GROUPS) {
    const box = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = group.title;
    box.append(legend);
    for (const s of group.sliders) {
      const label = document.createElement('label');
      const name = document.createElement('span');
      const value = document.createElement('b');
      const input = document.createElement('input');
      name.textContent = s.label;
      Object.assign(input, { type: 'range', min: String(s.min), max: String(s.max), step: String(s.step) });
      const refresh = () => {
        input.value = String(s.get(cfg));
        value.textContent = String(Number(s.get(cfg).toFixed(3)));
        value.classList.toggle('is-changed', s.get(cfg) !== s.get(CONFIG));
      };
      input.addEventListener('input', () => {
        s.set(cfg, Number(input.value));
        refresh();
        onChange();
      });
      refresh();
      refreshers.push(refresh);
      label.append(name, value, input);
      box.append(label);
    }
    panel.querySelector('.debug-groups')!.append(box);
  }

  panel.querySelector('[data-action="reset"]')!.addEventListener('click', () => {
    Object.assign(cfg, cloneConfig());
    refreshers.forEach((refresh) => refresh());
    onChange();
    status.textContent = 'Back to defaults';
  });
  panel.querySelector('[data-action="copy"]')!.addEventListener('click', () => {
    const json = JSON.stringify(tunedValues(cfg), null, 2);
    void copyText(json).then((copied) => {
      manual.hidden = copied;
      status.textContent = copied ? 'Copied' : 'Select the text below and copy it';
      if (copied) return;
      manual.value = json;
      manual.focus();
      manual.setSelectionRange(0, json.length);
    });
  });

  document.body.append(panel);
  // Lets automated play-tests read the state behind the screen.
  Object.assign(window, { mineGolf: { game, cfg } });
}

/** The clipboard API only exists on secure pages, so a phone on http://192.168.x.x needs the older route. */
async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* permission refused: try the older route */ }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.className = 'debug-copy-source';
  document.body.append(area);
  area.focus({ preventScroll: true });
  area.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* reported as not copied */ }
  area.remove();
  return copied;
}
