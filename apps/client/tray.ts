/** The bottom bar: resource cards, build costs and development cards. */
import {
  affordable, airfieldSpots, brokenSpots, hasAirfield, repairSpots, targetSpots, REPAIR_COSTS, capitalSpots, citySpots, roadSpots, settlementSpots, shipSpots, COSTS, DEV_CARDS, RESOURCES, TOKENS_PER_DEV, RESOURCE_NAME,
  type Command, type DevCard, type PlayerView,
} from '../../packages/rules';
import { button, el } from './dom';
import { gear, icon } from './icons';
import type { PanelState } from './panel';

export const DEV: Record<DevCard, { art: string; name: string; text: string }> = {
  guard: { art: '🛡️', name: 'Guard', text: 'Move the blocker and steal 1 card from a player with a building there. Guards stay in front of you: the first to play 3 earns Strongest Watch (+2 points).' },
  road: { art: '🛤️', name: 'Road Crew', text: 'Place 2 roads for free. They follow the normal road rules.' },
  bounty: { art: '🎁', name: 'Bounty', text: 'Take any 2 resource cards from the bank. They can be the same resource.' },
  embargo: { art: '⚖️', name: 'Embargo', text: 'Name a resource. Every other player gives you all of their cards of it.' },
  builder: { art: '🔨', name: 'Builder', text: 'Rebuild one of your broken structures for free: a settlement, city, capital or airfield.' },
  monument: { art: '🗿', name: 'Monument', text: 'Worth 1 victory point. It stays hidden and counts automatically.' },
};

export const renderDevHelp = (tokens = false) => el('div', {},
  el('p', {}, (tokens
    ? 'Costs 3 dev tokens. You get 1 when the blocker lands on a tile where you have a building. Block your own tile to get 2, but you must discard 1 card (no card, no tokens). Guard moves count too.'
    : 'Costs 1 wheat, 1 iron and 1 wool.') + ' You draw a random card. Play one per turn, before or after rolling, but not on the turn you bought it.'),
  el('div', { className: 'devgrid' }, ...DEV_CARDS.map((c) => el('article', {}, el('h3', {}, `${DEV[c].art} ${DEV[c].name}`), el('p', {}, DEV[c].text)))));

export function renderTray(view: PlayerView, ui: PanelState, send: (c: Command) => void, redraw: () => void, choose: (c: 'bounty' | 'embargo') => void, help: () => void): HTMLElement[] {
  const me = view.players[view.you];
  const hand = me.hand!;
  const myTurn = view.turn === view.you;
  const main = myTurn && view.phase === 'main';
  const admin = view.admin === view.you;
  const can = affordable(hand);
  const spots = { road: roadSpots, ship: shipSpots, settlement: settlementSpots, city: citySpots, capital: capitalSpots, airfield: airfieldSpots };

  const cards = el('div', { className: 'cards' }, ...RESOURCES.map((r) =>
    el('div', { className: `res ${r}${hand[r] ? '' : ' empty'}`, title: `${hand[r]} ${RESOURCE_NAME[r]}` }, icon(r, 34), !!hand[r] && el('b', {}, `x${hand[r]}`), el('small', {}, RESOURCE_NAME[r]))));

  const builds = el('div', { className: 'costs' }, ...(['road', 'ship', 'settlement', 'capital', 'missile', 'dev'] as const).map((kind) => {
    const byToken = kind === 'dev' && !!view.devTokens;
    const off = !main || !(admin || (byToken ? me.tokens >= TOKENS_PER_DEV : can[kind])) || (kind === 'dev' ? !view.deckCount : kind === 'missile' ? !hasAirfield(view, view.you) : !spots[kind](view, view.you).length);
    const b = button('', () => {
      if (kind === 'dev') return send({ type: 'buyDev' });
      if (kind === 'missile') return send({ type: 'buildMissile' });
      ui.mode = ui.mode === kind ? null : kind;
      redraw();
    }, off, ui.mode === kind ? 'cost selected' : 'cost');
    // One chip per card needed, lit for each one you hold.
    const chips = RESOURCES.flatMap((r) => Array.from({ length: (COSTS[kind] as Partial<Record<string, number>>)[r] ?? 0 }, (_, i) =>
      el('i', { className: i < hand[r] ? 'have' : '', title: RESOURCE_NAME[r] }, icon(r, 18))));
    b.append(el('b', {}, kind === 'dev' ? 'Dev card' : kind), el('span', {}, ...(byToken ? [gear(me.tokens), `${me.tokens}/${TOKENS_PER_DEV}`] : chips)));
    if (byToken) b.title = `${me.tokens} dev tokens. A card costs ${TOKENS_PER_DEV}.`;
    return b;
  }));
  const aim = (mode: 'launch' | 'repair', label: string, off: boolean, title: string) => {
    const b = button(label, () => { ui.mode = ui.mode === mode ? null : mode; redraw(); }, !main || off, ui.mode === mode ? 'cost selected' : 'cost');
    b.title = title;
    builds.append(b);
  };
  aim('launch', `🚀 Launch (${me.missiles})`, !me.missiles || (view.launched && !admin) || !hasAirfield(view, view.you) || !targetSpots(view, view.you).length, 'One launch per turn');
  aim('repair', '🔧 Repair', !repairSpots(view, view.you).length,
    Object.entries(REPAIR_COSTS).map(([k, cost]) => `${k}: ${Object.entries(cost).map(([r, n]) => `${n} ${RESOURCE_NAME[r as keyof typeof RESOURCE_NAME]}`).join(', ')}`).join('\n'));
  const upgrade = button('', () => { ui.mode = ui.mode === 'upgrade' ? null : 'upgrade'; redraw(); },
    !main || !(citySpots(view, view.you).length || airfieldSpots(view, view.you).length), ui.mode === 'upgrade' ? 'cost selected' : 'cost');
  upgrade.append(el('b', {}, 'Upgrade settlement'), el('span', {}, 'City or Airfield'));
  builds.children[2].after(upgrade);
  const info = button('ℹ️', help, false, 'info');
  info.setAttribute('aria-label', 'About development cards');
  builds.append(info);

  // Sits right of the resource cards.
  return [el('div', { className: 'hand' }, cards, renderDevMenu(view, ui, send, redraw, choose)), builds];
}

/** The list opens upward. It is fixed to the screen so the scrolling bar cannot cut it off. */
function placeDevMenu() {
  const summary = document.querySelector('.devmenu[open] summary');
  const list = summary?.nextElementSibling as HTMLElement | null | undefined;
  if (!summary || !list) return;
  const box = summary.getBoundingClientRect();
  list.style.left = `${Math.max(8, Math.min(box.left, innerWidth - list.offsetWidth - 8))}px`;
  list.style.bottom = `${innerHeight - box.top + 6}px`;
}
addEventListener('resize', placeDevMenu);
addEventListener('scroll', placeDevMenu, true);

/** The drop-down beside your cards stays as the player left it across redraws. */
let devOpen = false;

export function renderDevMenu(view: PlayerView, ui: PanelState, send: (c: Command) => void, redraw: () => void, choose: (c: 'bounty' | 'embargo') => void): HTMLElement {
  const me = view.players[view.you];
  const myTurn = view.turn === view.you;
  const admin = view.admin === view.you;
  const playable = myTurn && (view.phase === 'roll' || view.phase === 'main') && (admin || !view.devPlayed);
  const mine = [...me.dev.map((c) => [c, false] as const), ...me.fresh.map((c) => [c, true] as const)];
  const playCard = (c: DevCard) => {
    if (c === 'bounty' || c === 'embargo') return choose(c);
    if (c !== 'builder') return send({ type: 'playDev', card: c });
    ui.mode = ui.mode === 'builder' ? null : 'builder'; // then pick the structure on the board
    redraw();
  };
  const dev = el('div', { className: 'devs' }, ...(mine.length ? [] : [el('p', {}, 'No cards yet')]), ...mine.map(([c, fresh]) => {
    const b = button(`${DEV[c].art} ${DEV[c].name}${c === 'monument' ? ' (+1)' : fresh ? ' (next turn)' : ''}`,
      () => playCard(c), c === 'monument' || fresh || !playable || (c === 'builder' && !brokenSpots(view, view.you).length),
      c === 'builder' && ui.mode === 'builder' ? 'selected' : '');
    b.title = DEV[c].text;
    return b;
  }));

  const menu = el('details', { className: 'devmenu', open: devOpen }, el('summary', {}, `Dev cards (${mine.length})`), dev);
  menu.ontoggle = () => {
    devOpen = menu.open;
    placeDevMenu();
  };
  return menu;
}
