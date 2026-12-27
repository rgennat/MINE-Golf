import { CLUB_IDS, type ClubId } from '@mine-golf/shared/config';
import { FT, YD } from '@mine-golf/shared/math';
import type { ClubfaceButton } from '../game/clubface.ts';
import type { Game, ShotCard, VenueId } from '../game/game.ts';
import { bindHold } from '../input/bindControls.ts';

const VENUES: { id: VenueId; label: string }[] = [
  { id: 'range', label: 'Driving range' },
  { id: 'green', label: 'Sloped green' },
];
const HAND_KEY = 'mine-golf.left-handed';

export function getRefs(root: HTMLElement) {
  return <T extends HTMLElement = HTMLElement>(name: string): T => {
    const found = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!found) throw new Error(`Missing element: ${name}`);
    return found;
  };
}

/** Connects the HTML controls to the game and keeps the text up to date. Styling lives in render/theme.css. */
export class Hud {
  private readonly ref: ReturnType<typeof getRefs>;
  private readonly text = new Map<string, string>();
  private shownNotification = 0;
  private shownCard: ShotCard | null = null;

  constructor(private readonly root: HTMLElement, private readonly game: Game, private readonly onLayout: () => void) {
    this.ref = getRefs(root);
    game.setLeftHanded(readSetting(HAND_KEY) === '1');
    this.bindButtons();
    this.buildVenues();
  }

  update(): void {
    const { game } = this;
    const onGreen = game.lie === 'green' || game.putting;
    const distance = game.distanceToPin;
    this.set('pin', onGreen ? `${(distance / FT).toFixed(distance < 6 ? 1 : 0)} ft` : `${Math.round(distance / YD)} yd`);
    this.set('lie', game.cfg.surfaces[game.lie].name);
    this.set('stroke', game.terrain.resetAfterShot ? `Shots ${game.strokes}` : `Stroke ${game.strokes + (game.canAdjust || game.swinging ? 1 : 0)}`);
    this.set('turn', game.player.name);

    const wind = game.cfg.wind;
    this.set('wind', wind.speedMph < 0.5 ? 'Calm' : `${Math.round(wind.speedMph)} mph`);
    const arrow = this.ref('windArrow');
    arrow.hidden = wind.speedMph < 0.5;
    arrow.style.rotate = `${wind.directionDeg - game.aim}deg`;

    const { faceDeg, sideSpinRpm } = game.facePreview;
    this.set('angle', `${Math.abs(faceDeg).toFixed(1)}°`);
    this.set('angleUnit', Math.abs(faceDeg) < 0.05 ? 'square' : faceDeg > 0 ? 'open' : 'closed');
    this.set('spin', signed(sideSpinRpm / 1000, 1));

    const { readouts } = game;
    this.set('launch', readouts ? `${readouts.launchDeg.toFixed(1)}°` : '--');
    this.set('path', readouts ? `${signed(readouts.pathDeg, 1)}°` : '--');
    this.set('backspin', readouts ? `${Math.round(readouts.spinRpm / 10) * 10}` : '--');

    this.set('stance', game.cfg.stances[game.stance].name);
    this.set('clubName', game.cfg.clubs[game.clubId].name);
    this.set('lockLabel', game.locked ? 'Practice' : 'Live');
    this.root.classList.toggle('is-locked', game.locked);
    this.root.classList.toggle('is-busy', !game.canAdjust);
    this.set('hint', this.hint());
    this.ref('hint').hidden = this.hint() === '';
    this.ref('skipHint').hidden = !game.inFlight;
    this.updateNotification();
    this.updateCard();
  }

  private hint(): string {
    const { game } = this;
    if (!game.canAdjust || game.readouts) return '';
    return game.leftHanded ? 'Drag the hands around the ring, right side first' : 'Drag the hands around the ring, left side first';
  }

  private updateNotification(): void {
    const { notification } = this.game;
    const box = this.ref('notification');
    box.hidden = notification === null;
    if (!notification || notification.id === this.shownNotification) return;
    this.shownNotification = notification.id;
    this.set('noteTag', notification.practice ? 'Practice swing' : '');
    this.set('noteHeadline', notification.headline);
    this.set('noteDetail', notification.detail ?? '');
    box.classList.toggle('is-practice', notification.practice);
    // Restart the entrance animation when one result follows another.
    box.classList.remove('is-in');
    void box.offsetWidth;
    box.classList.add('is-in');
  }

  private updateCard(): void {
    const { card } = this.game;
    if (card === this.shownCard) return;
    this.shownCard = card;
    const box = this.ref('card');
    box.hidden = card === null;
    if (!card) return;
    const far = (m: number) => (card.putt ? `${(m / FT).toFixed(1)} ft` : `${Math.round(m / YD)} yd`);
    const rows = [
      ['Carry', card.putt ? '--' : far(card.carryM)],
      ['Total', card.holed ? `${far(card.totalM)}, holed` : far(card.totalM)],
      ['Ball speed', `${card.ballSpeedMph.toFixed(card.putt ? 1 : 0)} mph`],
      ['Launch', `${card.launchDeg.toFixed(1)}°`],
      ['Spin', `${Math.round(card.spinRpm / 10) * 10} rpm`],
      ['Strike', card.strike],
    ];
    box.replaceChildren(...rows.map(([label, value]) => {
      const row = document.createElement('div');
      row.append(element('span', label!), element('b', value!));
      return row;
    }));
  }

  private bindButtons(): void {
    const { game, ref } = this;
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-face]')) {
      const action = button.dataset.face as ClubfaceButton;
      bindHold(button, () => game.pressFace(action), () => game.releaseFace(action));
    }
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-aim]')) {
      bindHold(button, () => game.pressAim(Number(button.dataset.aim)), () => game.releaseAim());
    }
    ref('lockButton').addEventListener('click', () => game.toggleLock());
    ref('stanceButton').addEventListener('click', () => game.cycleStance());
    ref('sceneCanvas').addEventListener('click', () => game.skip());

    const map = ref('map');
    const toggleMap = () => {
      game.mapExpanded = !game.mapExpanded;
      this.root.classList.toggle('is-map-open', game.mapExpanded);
      this.onLayout();
    };
    map.addEventListener('click', toggleMap);
    map.addEventListener('keydown', (e) => { if (e.key === 'Enter') toggleMap(); });

    ref('clubsButton').addEventListener('click', () => {
      if (!game.canAdjust) return;
      this.buildBag();
      ref('bag').hidden = false;
    });
    ref('menuButton').addEventListener('click', () => {
      ref('nextStart').hidden = game.terrain.starts.length < 2;
      this.markChoices();
      ref('menu').hidden = false;
    });
    for (const name of ['bag', 'menu']) {
      const backdrop = ref(name);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.hidden = true; });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      ref('bag').hidden = true;
      ref('menu').hidden = true;
      if (game.mapExpanded) toggleMap();
    });
    ref('nextStart').addEventListener('click', () => {
      game.nextStart();
      ref('menu').hidden = true;
    });
    for (const button of ref('handChoice').querySelectorAll<HTMLElement>('[data-hand]')) {
      button.addEventListener('click', () => {
        const left = button.dataset.hand === 'left';
        game.setLeftHanded(left);
        writeSetting(HAND_KEY, left ? '1' : '0');
        this.markChoices();
        this.onLayout();
      });
    }
  }

  private buildVenues(): void {
    this.ref('venueChoice').replaceChildren(...VENUES.map(({ id, label }) => {
      const button = element('button', label);
      button.dataset.venue = id;
      button.addEventListener('click', () => {
        this.game.setVenue(id);
        this.ref('menu').hidden = true;
      });
      return button;
    }));
  }

  private markChoices(): void {
    for (const b of this.ref('venueChoice').querySelectorAll<HTMLElement>('[data-venue]')) {
      b.classList.toggle('is-chosen', b.dataset.venue === this.game.terrain.id);
    }
    for (const b of this.ref('handChoice').querySelectorAll<HTMLElement>('[data-hand]')) {
      b.classList.toggle('is-chosen', (b.dataset.hand === 'left') === this.game.leftHanded);
    }
  }

  private buildBag(): void {
    const { game } = this;
    const suggested = game.suggestedClub;
    this.ref('bagList').replaceChildren(...CLUB_IDS.map((id: ClubId) => {
      const club = game.cfg.clubs[id];
      const button = element('button', '');
      button.append(element('b', club.name), element('span', club.carryYd > 0 ? `${club.carryYd} yd` : 'Greens'));
      if (id === suggested) button.append(element('em', 'Suggested'));
      button.classList.toggle('is-chosen', id === game.clubId);
      button.dataset.club = id;
      button.addEventListener('click', () => {
        game.selectClub(id);
        this.ref('bag').hidden = true;
      });
      return button;
    }));
  }

  private set(name: string, value: string): void {
    if (this.text.get(name) === value) return;
    this.text.set(name, value);
    this.ref(name).textContent = value;
  }
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function signed(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return text;
  return `${value > 0 ? '+' : '-'}${text}`;
}

// Storage can be blocked in private browsing. The setting then lasts for this visit only.
function readSetting(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeSetting(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* kept in memory by the game */ }
}
