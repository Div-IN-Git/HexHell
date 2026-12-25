/** Music and sound effects. Effects come from comparing two views, so local, bot and online games all sound the same. */
import type { PlayerView } from '../../packages/rules';
import { SOUNDS } from './assets/sounds';
import { button, el } from './dom';

const FINAL_MUSIC_POINTS = 10;
const MUSIC_VOLUME = 0.35;
const KEY = 'archipelago:muted';

let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

/** Slider positions from 0 to 1; 1 is the original loudness. */
const level = (key: string): number => {
  try {
    const saved = Number(localStorage.getItem(key) ?? 1);
    return saved >= 0 && saved <= 1 ? saved : 1;
  } catch { return 1; }
};
const MUSIC_KEY = 'archipelago:music-volume';
const BLAST_KEY = 'archipelago:blast-volume';
let musicLevel = level(MUSIC_KEY);
let blastLevel = level(BLAST_KEY);

const music = new Audio(SOUNDS.music);
music.loop = true;
music.volume = MUSIC_VOLUME * musicLevel;
let final = false;

/** Browsers refuse to play before the first click or key press, so a refusal is ignored. */
const start = (audio: HTMLAudioElement) => void audio.play().catch(() => {});
const resume = () => { if (!muted && !document.hidden && music.paused) start(music); };
const play = (src: string, volume = 1) => {
  if (muted || !volume) return;
  const audio = new Audio(src);
  audio.volume = volume;
  start(audio);
};

addEventListener('pointerdown', resume);
addEventListener('keydown', resume);
document.addEventListener('visibilitychange', () => (document.hidden ? music.pause() : resume()));

function setFinal(next: boolean) {
  if (next === final) return;
  final = next;
  music.src = next ? SOUNDS.musicFinal : SOUNDS.music;
  resume();
}

/** Call when a match is left: back to the normal music. */
export const resetMusic = () => setFinal(false);

/** True when the dice were thrown between two views. Opening rolls all happen before turn 1, so they are counted. */
export function diceThrown(before: PlayerView | null, after: PlayerView): boolean {
  const opening = (v: PlayerView) => v.opening?.rolls.reduce((n, r) => n + r.length, 0) ?? 0;
  return !!after.dice && (!before?.dice || before.turnNumber !== after.turnNumber || opening(before) !== opening(after));
}

export function playFor(before: PlayerView | null, after: PlayerView) {
  // Stays on for the rest of the match, even if that player then loses points.
  if (after.players.some((p) => p.points >= FINAL_MUSIC_POINTS)) setFinal(true);
  if (!before) return; // first view of a match or a rejoin: nothing just happened

  if (diceThrown(before, after)) play(SOUNDS.diceRoll);

  const added = (a: Record<number, number>, b: Record<number, number>) => Object.keys(b).some((id) => !(id in a));
  let placed = added(before.roads, after.roads) || added(before.ships, after.ships);
  let city = false, capital = false, bomb = false;
  for (const [id, b] of Object.entries(after.buildings)) {
    const old = before.buildings[Number(id)];
    if ((b.hits ?? 0) > (old?.hits ?? 0)) bomb = true;
    if (old?.kind === b.kind) continue;
    if (b.kind === 'city') city = true;
    else if (b.kind === 'capital') capital = true;
    else placed = true;
  }
  if (placed) play(SOUNDS.settlementRoad);
  if (city) play(SOUNDS.city);
  if (capital) play(SOUNDS.capital);
  if (bomb) play(SOUNDS.bomb, blastLevel);

  const robbed = (v: PlayerView) => v.stats?.robbed.reduce((sum, n) => sum + n, 0) ?? 0;
  if (robbed(after) > robbed(before)) play(SOUNDS.stealCard);
}

/** One labelled volume slider that remembers its position. */
function slider(name: string, key: string, value: number, set: (value: number) => void) {
  const input = el('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(value * 100)) });
  const shown = el('output', {}, `${input.value}%`);
  input.oninput = () => {
    shown.textContent = `${input.value}%`;
    set(Number(input.value) / 100);
    try { localStorage.setItem(key, String(Number(input.value) / 100)); } catch { /* storage blocked */ }
  };
  return el('label', {}, el('span', {}, name), shown, input);
}

/** The corner button and the small panel it opens. */
export function volumeControl() {
  const mute = button('', () => {
    muted = !muted;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* storage blocked */ }
    if (muted) music.pause();
    else resume();
    label();
  });
  const panel = el('div', { id: 'volume-panel', hidden: true },
    slider('Background music', MUSIC_KEY, musicLevel, (v) => {
      musicLevel = v;
      music.volume = MUSIC_VOLUME * v;
      music.muted = !v; // some phones ignore volume, but do obey mute
    }),
    slider('Blast effect', BLAST_KEY, blastLevel, (v) => (blastLevel = v)),
    mute);
  const toggle = button('', () => show(!!panel.hidden));
  toggle.id = 'volume';
  toggle.setAttribute('aria-label', 'Volume');
  const show = (open: boolean) => {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  const label = () => {
    toggle.textContent = muted ? '🔇' : '🔊';
    mute.textContent = muted ? 'Turn sound on' : 'Mute all sound';
  };
  music.muted = !musicLevel;
  label();
  show(false);
  const root = el('div', {}, toggle, panel);
  addEventListener('pointerdown', (e) => { if (!root.contains(e.target as Node)) show(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') show(false); });
  return root;
}
