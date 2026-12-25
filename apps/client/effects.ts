/** Overlays on the game window: the rolling dice and resource pop-ups. */
import { RESOURCES, RESOURCE_NAME, type Gain } from '../../packages/rules';
import { el } from './dom';
import { icon } from './icons';

const PIPS = ['', '5', '1 9', '1 5 9', '1 3 7 9', '1 3 5 7 9', '1 3 4 6 7 9'].map((s) => s.split(' ').map(Number));
const die = () => el('div', { className: 'die' }, ...Array.from({ length: 9 }, () => el('i')));
const face = (node: HTMLElement, value: number) => [...node.children].forEach((pip, i) => pip.classList.toggle('on', PIPS[value].includes(i + 1)));

let timers: ReturnType<typeof setTimeout>[] = [];

export function rollDice(stage: HTMLElement, [a, b]: [number, number]) {
  clearEffects(stage, '.dice');
  const dice = [die(), die()];
  const total = el('b', {}, '');
  stage.append(el('div', { className: 'dice', role: 'status' }, ...dice, total));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frames = still ? 0 : 9;
  for (let i = 0; i < frames; i++) {
    timers.push(setTimeout(() => dice.forEach((d) => face(d, 1 + Math.floor(Math.random() * 6))), i * 80));
  }
  // The faces shown while tumbling are decoration; the final ones come from the server.
  timers.push(setTimeout(() => {
    face(dice[0], a);
    face(dice[1], b);
    total.textContent = String(a + b);
    dice[0].parentElement!.classList.add('landed');
  }, frames * 80));
  timers.push(setTimeout(() => clearEffects(stage, '.dice'), frames * 80 + 1400));
}

export function showGains(feed: HTMLElement, gains: Gain[], names: string[], colour: (seat: number) => string) {
  for (const gain of gains) {
    for (const r of RESOURCES) {
      const count = gain.cards[r];
      if (!count) continue;
      const pop = el('div', { className: 'gain' }, icon(r, 18), `${names[gain.seat]}: +${count} ${RESOURCE_NAME[r]}`);
      pop.style.borderColor = colour(gain.seat);
      feed.append(pop);
      setTimeout(() => pop.remove(), 4000);
    }
  }
  while (feed.children.length > 8) feed.firstChild!.remove();
}

/** A missile hit: the sea and tiles flash, then shake hard and settle. */
export function shake(node: HTMLElement) {
  const jolts = [[0, 0], [-34, 18], [30, -24], [-26, -16], [24, 18], [-18, 12], [15, -11], [-11, -7], [8, 6], [-5, 3], [3, -2], [0, 0]];
  node.animate(jolts.map(([x, y], i) => {
    const force = 1 - i / (jolts.length - 1); // dies away
    return {
      // Slightly enlarged while shaking, so no edge of the sea comes into view.
      transform: `translate(${x}px, ${y}px) rotate(${(i % 2 ? 1.8 : -1.8) * force}deg) scale(${1 + 0.14 * force})`,
      filter: `brightness(${i === 1 ? 1.9 : 1})`,
    };
  }), { duration: 900, easing: 'linear' });
}

export function clearEffects(stage: HTMLElement, selector = '.dice') {
  if (selector === '.dice') {
    timers.forEach(clearTimeout);
    timers = [];
  }
  stage.querySelectorAll(selector).forEach((node) => node.remove());
}
