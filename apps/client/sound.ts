/** Music and sound effects. Effects come from comparing two views, so local, bot and online games all sound the same. */
import type { PlayerView } from '../../packages/rules';
import { SOUNDS } from './assets/sounds';

const FINAL_MUSIC_POINTS = 10;
const MUSIC_VOLUME = 0.35;
const KEY = 'archipelago:muted';

let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }

const music = new Audio(SOUNDS.music);
music.loop = true;
music.volume = MUSIC_VOLUME;
let final = false;

/** Browsers refuse to play before the first click or key press, so a refusal is ignored. */
const start = (audio: HTMLAudioElement) => void audio.play().catch(() => {});
const resume = () => { if (!muted && !document.hidden && music.paused) start(music); };
const play = (src: string) => { if (!muted) start(new Audio(src)); };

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
  if (bomb) play(SOUNDS.bomb);

  const robbed = (v: PlayerView) => v.stats?.robbed.reduce((sum, n) => sum + n, 0) ?? 0;
  if (robbed(after) > robbed(before)) play(SOUNDS.stealCard);
}

export function muteButton() {
  const node = document.createElement('button');
  node.type = 'button';
  node.id = 'mute';
  const label = () => {
    node.textContent = muted ? '🔇' : '🔊';
    node.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
  };
  node.onclick = () => {
    muted = !muted;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* storage blocked */ }
    if (muted) music.pause();
    else resume();
    label();
  };
  label();
  return node;
}
