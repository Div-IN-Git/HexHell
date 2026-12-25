import {
  colourOf, cssColour, handSize, islandsSettled, turnOrder, RESOURCES, RESOURCE_NAME, WIN_POINTS,
  type Command, type Cost, type PlayerView, type Resource,
} from '../../packages/rules';
import { type BuildMode } from './board';
import { button, el } from './dom';

export interface PanelState {
  mode: BuildMode;
  give: Resource;
  get: Resource;
  discard: Cost;
  tab: 'bank' | 'players';
  count: number; // bank trades made at once
  offerGive: Cost;
  offerWant: Cost;
  blockerTile: number | null;
  blockerDiscard?: Resource; // card given up for blocking your own tile
}
export const freshPanel = (): PanelState => ({ mode: null, give: 'wood', get: 'clay', discard: {}, blockerTile: null, tab: 'bank', count: 1, offerGive: {}, offerWant: {} });

export const cost = (c: Cost) => RESOURCES.filter((r) => c[r]).map((r) => `${c[r]} ${RESOURCE_NAME[r]}`).join(', ');

/** Monument points that only their owner can see until the match ends. */
const secretPoints = (view: PlayerView, p: PlayerView['players'][number]) =>
  p.seat === view.you && view.phase !== 'over' ? [...p.dev, ...p.fresh].filter((c) => c === 'monument').length : 0;

export function renderPanel(view: PlayerView, ui: PanelState, send: (c: Command) => void, redraw: () => void, seconds?: number) {
  const me = view.players[view.you];
  const hand = me.hand!;
  const myTurn = view.turn === view.you;
  const main = myTurn && view.phase === 'main';
  const who = view.players[view.turn].name;

  const status =
    view.phase === 'over' ? `${view.players[view.winner!].name} won the match!`
    : view.phase === 'discard' ? (view.pendingDiscards[view.you] ? `Seven! Discard ${view.pendingDiscards[view.you]} cards` : 'Waiting for discards')
    : view.phase === 'order' ? (!myTurn ? `${who} is rolling for turn order`
      : `${me.name === 'You' ? '' : `${me.name}: `}${view.opening!.rolls[view.you].length ? 'Tie! Roll again' : 'Roll to decide the turn order'}`)
    : !myTurn ? `${who} is playing`
    : view.phase === 'setup' ? `Place your ${view.setupVertex === null ? 'settlement' : 'road'} on a white dot`
    : view.freeRoads ? `Road crew: place ${view.freeRoads} free road(s)`
    : ui.mode === 'builder' ? 'Builder: pick a broken structure to rebuild'
    : view.phase === 'roll' ? 'Your turn: roll the dice'
    : view.phase === 'blocker' ? 'Move the blocker: pick a tile'
    : ui.mode ? `Pick a white dot for your ${ui.mode}` : 'Trade, build or end your turn';

  // Listed in turn order once the opening rolls have decided it.
  const players = el('ul', { className: 'players' }, ...turnOrder(view).map((seat, place) => {
    const p = view.players[seat];
    const rolled = view.opening?.rolls[seat].join(', then ');
    const li = el('li', { className: p.seat === view.turn ? 'active' : '' },
      el('b', {}, view.order ? `${place + 1}. ${p.name}` : p.name),
      view.phase !== 'order' && el('strong', { className: 'score' }, `${p.points}/${WIN_POINTS} pts`),
      el('span', {}, view.phase === 'order' ? (rolled ? `rolled ${rolled}` : 'yet to roll') : `${secretPoints(view, p) ? `${secretPoints(view, p)} of your points hidden from others · ` : ''}${p.cards} cards · ${p.devCount} dev · ${p.guards} guards${view.devTokens ? ` · ${p.tokens} tokens` : ''}${view.strongestWatch?.seat === p.seat ? ' · strongest watch' : ''}${view.longestRoad?.seat === p.seat ? ' · longest road' : ''}${islandsSettled(view, p.seat) ? ` · ${islandsSettled(view, p.seat)} isle` : ''}`));
    li.style.borderLeftColor = cssColour(colourOf(view.players, p.seat));
    return li;
  }));

  const parts: HTMLElement[] = [
    el('p', { className: 'status', role: 'status' }, status),
    el('p', { className: 'meta' }, [view.dice ? `Dice ${view.dice[0]} + ${view.dice[1]} = ${view.dice[0] + view.dice[1]}` : '', seconds !== undefined ? `${seconds}s left` : ''].filter(Boolean).join(' · ')),
    players,
  ];

  if (view.phase === 'discard' && view.pendingDiscards[view.you]) {
    const chosen = handSize(ui.discard);
    parts.push(el('div', { className: 'box' },
      ...RESOURCES.filter((r) => hand[r]).map((r) => button(`${RESOURCE_NAME[r]} ${ui.discard[r] ?? 0}/${hand[r]} +`, () => {
        if ((ui.discard[r] ?? 0) < hand[r] && chosen < view.pendingDiscards[view.you]) ui.discard[r] = (ui.discard[r] ?? 0) + 1;
        redraw();
      })),
      button('Reset', () => { ui.discard = {}; redraw(); }),
      button('Discard', () => send({ type: 'discard', cards: ui.discard }), chosen !== view.pendingDiscards[view.you], 'primary')));
  }

  if (myTurn && (view.phase === 'roll' || view.phase === 'order')) parts.push(button(view.phase === 'order' && view.opening!.rolls[view.you].length ? 'Roll again' : 'Roll dice', () => send({ type: 'roll' }), false, 'primary wide'));

  if (main) {
    parts.push(button('End turn', () => send({ type: 'endTurn' }), false, 'primary wide'));
  }

  return parts;
}
