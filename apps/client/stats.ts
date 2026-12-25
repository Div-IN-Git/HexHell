/** Dice and player statistics, shown in the overlay. */
import type { PlayerView } from '../../packages/rules';
import { el } from './dom';

const table = (head: string[], rows: (string | number | HTMLElement)[][]) =>
  el('div', { className: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, typeof c === 'object' ? c : String(c))))))));

const luck = (percent: number) =>
  el('b', { className: percent > 100 ? 'lucky' : percent < 80 ? 'unlucky' : '' }, `${percent}%`);

export function renderDiceStats(view: PlayerView): HTMLElement {
  const rolls = view.stats?.rolls ?? [];
  const mine = new Set(view.board.tiles
    .filter((t) => t.vertices.some((v) => view.buildings[v]?.seat === view.you))
    .map((t) => t.number));
  const rows = Array.from({ length: 11 }, (_, i) => {
    const n = i + 2;
    const times = rolls.filter((r) => r.total === n).length;
    const odds = (6 - Math.abs(7 - n)) / 36;
    const expected = odds * rolls.length;
    const last = rolls.map((r) => r.total).lastIndexOf(n);
    const ago = rolls.length - 1 - last;
    return [
      mine.has(n) ? `${n} ★` : n, times, expected.toFixed(1),
      `${times >= expected ? '+' : ''}${(times - expected).toFixed(1)}`,
      `${rolls.length ? Math.round((100 * times) / rolls.length) : 0}% / ${Math.round(100 * odds)}%`,
      last < 0 ? 'never' : ago === 0 ? 'last roll' : `${ago} ${ago === 1 ? 'roll' : 'rolls'} ago`,
    ];
  });
  return el('div', {},
    el('p', { className: 'meta' }, `${rolls.length} rolls so far. ★ marks numbers your buildings sit on.`),
    table(['Roll', 'Times', 'Expected', '±', 'Share / odds', 'Last seen'], rows));
}

export function renderPlayerStats(view: PlayerView): HTMLElement {
  const s = view.stats;
  const rows = view.players.map((p) => {
    const own = (s?.rolls ?? []).filter((r) => r.seat === p.seat);
    const expected = s?.expected[p.seat] ?? 0;
    return [
      p.name, own.length,
      own.length ? (own.reduce((n, r) => n + r.total, 0) / own.length).toFixed(1) : '–',
      own.filter((r) => r.total === 7).length,
      s?.harvested[p.seat] ?? 0,
      expected ? luck(Math.round((100 * s!.harvested[p.seat]) / expected)) : '–',
      s?.robbed[p.seat] ?? 0,
      s?.blocked[p.seat] ?? 0,
    ];
  });
  return el('div', {},
    el('p', { className: 'meta' }, 'Luck compares cards harvested with the average for your buildings. Blocked counts cards the blocker held back.'),
    table(['Player', 'Rolls', 'Avg', '7s', 'Harvested', 'Luck', 'Robbed', 'Blocked'], rows));
}
