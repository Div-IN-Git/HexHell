import { MAP_SIZES, MAP_SIZE_NAME, type MapSize, victimsAt, blockerPenaltyDue, handSize, assignColours, colourOf, cssColour, affordable, citySpots, airfieldSpots, COSTS, RESOURCES, RESOURCE_NAME, type PlayerView, type Resource } from '../../packages/rules';
import { createBoard } from './board';
import { colourPicker } from './colours';
import { clearEffects, rollDice, shake, showGains } from './effects';
import { icon } from './icons';
import { renderDevHelp, renderTray, DEV } from './tray';
import { button, el, select } from './dom';
import { renderTrade } from './trade';
import { diceThrown, playFor, volumeControl, resetMusic } from './sound';
import { renderDiceStats, renderPlayerStats } from './stats';
import { freshPanel, renderPanel } from './panel';
import { localSession, onlineSession, type Handlers, type OnlineSession, type Session, type Update } from './session';
import './style.css';

const OFFLINE_ONLY = import.meta.env.VITE_OFFLINE === '1';
// `npm run host` serves the page and the game from one address, so reuse it.
const SERVER = import.meta.env.VITE_SAME_ORIGIN
  ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
  : import.meta.env.VITE_SERVER ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname || 'localhost'}:2567`;
const $ = (id: string) => document.getElementById(id)!;

let session: Session | null = null;
let view: PlayerView | null = null;
/** When the current turn times out, by this device's own clock. */
let endsAt: number | undefined;
const secondsLeft = () => (endsAt === undefined ? undefined : Math.max(0, Math.round((endsAt - Date.now()) / 1000)));
const setClock = (left: number | undefined) => (endsAt = left === undefined ? undefined : Date.now() + left * 1000);
let ui = freshPanel();
let log: string[] = [];

type Overlay = 'trade' | 'dice' | 'players' | 'help' | 'bounty' | 'embargo' | 'upgrade' | 'steal' | 'reveal' | 'penalty' | null;
/** Set between picking a face-down card and learning what it was. */
let stealing: { hand: Record<Resource, number>; from: string } | null = null;
let stolen: { resource: Resource; from: string } | null = null;
let upgradeAt = 0;
let picks: Resource[] = [];
let overlay: Overlay = null;
const TITLES = { trade: 'Trade', dice: 'Dice statistics', players: 'Player statistics', help: 'Development cards', bounty: DEV.bounty.name, embargo: DEV.embargo.name, upgrade: 'Upgrade settlement', steal: 'Pick a card to steal', reveal: 'You stole a card', penalty: 'Block your own tile' };

function openOverlay(next: Overlay) {
  overlay = next;
  picks = [];
  drawOverlay();
  if (next) $('overlay').querySelector<HTMLButtonElement>('.close')!.focus();
}

function drawOverlay() {
  const root = $('overlay');
  root.hidden = !overlay || !view;
  if (!overlay || !view) return root.replaceChildren();
  const close = button('✕', () => openOverlay(null), false, 'close');
  close.setAttribute('aria-label', 'Close');
  const body = overlay === 'trade' ? renderTrade(view, ui, (c) => session!.send(c), redraw)
    : overlay === 'help' ? renderDevHelp(view.devTokens)
    : overlay === 'bounty' || overlay === 'embargo' ? renderChoice(overlay)
    : overlay === 'steal' ? renderSteal()
    : overlay === 'penalty' ? renderPenalty()
    : overlay === 'reveal' ? renderReveal()
    : overlay === 'upgrade' ? renderUpgrade()
    : overlay === 'dice' ? renderDiceStats(view) : renderPlayerStats(view);
  const box = el('div', { className: `modal ${overlay}-box` }, el('header', {}, el('h2', {}, TITLES[overlay]), close), body);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', TITLES[overlay]);
  root.replaceChildren(box);
}

/** Bounty needs two resources, Embargo one. */
function renderChoice(card: 'bounty' | 'embargo') {
  const wanted = card === 'bounty' ? 2 : 1;
  return el('div', {}, el('p', {}, DEV[card].text),
    el('div', { className: 'box' }, ...RESOURCES.map((r) => button(RESOURCE_NAME[r], () => {
      picks.push(r);
      if (picks.length < wanted) return drawOverlay();
      const chosen = picks;
      openOverlay(null);
      session!.send({ type: 'playDev', card, picks: chosen });
    }))),
    el('p', { className: 'meta' }, picks.length ? `Chosen: ${picks.map((r) => RESOURCE_NAME[r]).join(', ')}` : ''));
}

/** A settlement becomes a city or an airfield. */
function renderUpgrade() {
  const v = view!;
  const hand = v.players[v.you].hand!;
  const choice = (label: string, kind: 'city' | 'airfield', spots: number[], type: 'buildCity' | 'buildAirfield') => {
    const cost = Object.entries(COSTS[kind]).map(([r, n]) => `${n} ${RESOURCE_NAME[r as Resource]}`).join(', ');
    const can = v.turn === v.you && v.phase === 'main' && spots.includes(upgradeAt) && (v.admin === v.you || affordable(hand)[kind]);
    return button(`${label} · ${cost}`, () => { openOverlay(null); session!.send({ type, vertex: upgradeAt }); }, !can, 'choice');
  };
  return el('div', {},
    choice('🏰 City (2 points)', 'city', citySpots(v, v.you), 'buildCity'),
    choice('✈️ Airfield (−2 points, fires missiles)', 'airfield', airfieldSpots(v, v.you), 'buildAirfield'));
}

/** Blocking your own tile: choose the card to give up, or close to pick another tile. */
function renderPenalty() {
  const v = view!;
  const hand = v.players[v.you].hand!;
  return el('div', {}, el('p', {}, 'You get 2 dev tokens. Choose 1 card to discard.'),
    el('div', { className: 'box' }, ...RESOURCES.filter((r) => hand[r]).map((r) =>
      button(`${RESOURCE_NAME[r]} (${hand[r]})`, () => {
        ui.blockerDiscard = r;
        openOverlay(null);
        finishBlocker(ui.blockerTile!);
      }))));
}

/** Choose a victim if there is one, otherwise move the blocker straight away. */
function finishBlocker(tile: number) {
  const v = view!;
  ui.blockerTile = tile;
  if (victimsAt(v, tile, v.you, v.players.map((p) => p.cards)).length) {
    stealing = null;
    openOverlay('steal');
    redraw();
  } else session?.send({ type: 'moveBlocker', tile, victim: null, discard: ui.blockerDiscard });
}

/** One line of face-down cards for each player the blocker touches. */
function renderSteal() {
  const v = view!;
  const tile = ui.blockerTile;
  if (tile === null || v.phase !== 'blocker') return el('div', {});
  let n = 0;
  return el('div', {}, ...victimsAt(v, tile, v.you, v.players.map((p) => p.cards)).map((seat) =>
    el('section', {}, el('h3', {}, v.players[seat].name),
      el('div', { className: 'backs' }, ...Array.from({ length: v.players[seat].cards }, (_, i) => {
        const card = button('', () => {
          if (stealing) return;
          const before = { ...v.players[v.you].hand! };
          if (ui.blockerDiscard) before[ui.blockerDiscard]--; // so stealing the same resource still shows
          stealing = { hand: before, from: v.players[seat].name };
          card.classList.add('picked');
          setTimeout(() => session?.send({ type: 'moveBlocker', tile, victim: seat, discard: ui.blockerDiscard }), 350);
        }, false, 'back');
        card.style.animationDelay = `${n++ * 60}ms`;
        card.setAttribute('aria-label', `Card ${i + 1} of ${v.players[seat].name}`);
        return card;
      })))));
}

function renderReveal() {
  if (!stolen) return el('div', {});
  const { resource, from } = stolen;
  return el('div', { className: 'reveal' },
    el('div', { className: `res flip ${resource}` }, icon(resource, 48), el('small', {}, RESOURCE_NAME[resource])),
    el('p', {}, `from ${from}`));
}

/** Shows the stolen card once the hand changes. */
function showStolen() {
  if (!stealing || !view || view.phase === 'blocker') return;
  const hand = view.players[view.you].hand;
  const resource = hand && RESOURCES.find((r) => hand[r] > stealing!.hand[r]);
  const from = stealing.from;
  stealing = null;
  if (!resource) return openOverlay(null);
  stolen = { resource, from };
  openOverlay('reveal');
  const shown = stolen;
  setTimeout(() => { if (overlay === 'reveal' && stolen === shown) openOverlay(null); }, 2500);
}

let zoom = 1;
/** Bigger maps are drawn smaller to fit, so they can be zoomed in further. */
const maxZoom = () => 2.5 * board.sizeFactor();
function setZoom(next: number) {
  const sea = $('sea');
  const centre = (pos: number, size: number, full: number) => (pos + size / 2) / full;
  const x = centre(sea.scrollLeft, sea.clientWidth, sea.scrollWidth);
  const y = centre(sea.scrollTop, sea.clientHeight, sea.scrollHeight);
  zoom = Math.min(maxZoom(), Math.max(1, next));
  $('board').style.width = $('board').style.height = `${zoom * 100}%`;
  board.scale?.getParentBounds();
  board.scale?.refresh();
  sea.scrollLeft = x * sea.scrollWidth - sea.clientWidth / 2;
  sea.scrollTop = y * sea.scrollHeight - sea.clientHeight / 2;
  ($('zoom-in') as HTMLButtonElement).disabled = zoom >= maxZoom();
  ($('zoom-out') as HTMLButtonElement).disabled = zoom <= 1;
}

const board = createBoard($('board'), {
  vertex: (vertex) => {
    if (view?.phase === 'setup') session?.send({ type: 'placeSetupSettlement', vertex });
    else if (ui.mode === 'builder') session?.send({ type: 'playDev', card: 'builder', vertex });
    else if (ui.mode === 'upgrade') { upgradeAt = vertex; openOverlay('upgrade'); }
    else if (ui.mode === 'capital') session?.send({ type: 'buildCapital', vertex });
    else if (ui.mode === 'launch') session?.send({ type: 'launchMissile', vertex });
    else if (ui.mode === 'repair') session?.send({ type: 'repair', vertex });
    else session?.send({ type: 'buildSettlement', vertex });
  },
  edge: (edge) => session?.send({ type: view?.phase === 'setup' ? 'placeSetupRoad' : view?.freeRoads ? 'buildRoad' : ui.mode === 'ship' ? 'buildShip' : 'buildRoad', edge }),
  tile: (tile) => {
    if (!view) return;
    ui.blockerDiscard = undefined;
    ui.blockerTile = tile;
    if (view.devTokens && blockerPenaltyDue(view, view.you, tile, handSize(view.players[view.you].hand!))) openOverlay('penalty');
    else finishBlocker(tile);
  },
});

function redraw() {
  if (!view) return;
  board.show(view, ui.mode);
  ($('zoom-in') as HTMLButtonElement).disabled = zoom >= maxZoom();
  const offers = view.offers.filter((o) => o.from !== view!.you && !o.declined.includes(view!.you)).length;
  $('tray').replaceChildren(...renderTray(view, ui, (c) => session!.send(c), redraw, openOverlay, () => openOverlay('help')));
  $('tray').querySelector('.costs')!.append(button(offers ? `Trade (${offers} new)` : 'Trade', () => openOverlay('trade'), view.phase === 'over', offers ? 'cost selected' : 'cost'));
  $('panel').replaceChildren(
    ...renderPanel(view, ui, (c) => session!.send(c), redraw, secondsLeft()),
    el('h2', {}, 'Stats'),
    el('div', { className: 'box' }, button('Dice stats', () => openOverlay('dice')), button('Player stats', () => openOverlay('players'))),
    ...(session?.toggleAdmin ? [button(view.admin === view.you ? '🛠️ Admin mode: ON' : '🛠️ Admin mode: off', () => session!.toggleAdmin!(), false, view.admin === view.you ? 'selected' : '')] : []),
    el('h2', {}, 'Log'),
    el('ol', { className: 'log' }, ...log.map((line) => el('li', {}, line))),
    button('Leave match', showMenu),
  );
  drawOverlay();
}

const handlers: Handlers = {
  clock: setClock,
  update(u: Update) {
    if (view?.version !== u.view.version) {
      const discard = u.view.phase === 'discard' && u.view.pendingDiscards[u.view.you] ? ui.discard : {};
      // Trade drafts last until the turn changes.
      const drafts = view?.turnNumber === u.view.turnNumber ? { offerGive: ui.offerGive, offerWant: ui.offerWant } : {};
      ui = { ...freshPanel(), give: ui.give, get: ui.get, tab: ui.tab, ...drafts, discard };
    }
    const rolled = diceThrown(view, u.view);
    const struck = view ? Object.entries(u.view.buildings).filter(([v, b]) => (b.hits ?? 0) > (view!.buildings[Number(v)]?.hits ?? 0)) : [];
    playFor(view, u.view);
    view = u.view;
    if ((overlay === 'steal' || overlay === 'penalty') && view.phase !== 'blocker') overlay = null;
    queueMicrotask(() => {
      if (struck.length) shake($('sea'));
      for (const [v] of struck) board.blast(Number(v));
      showStolen();
    });
    if (view.phase === 'discard') overlay = null; // discarding happens in the side panel
    if (rolled) rollDice($('stage'), view.dice!);
    if (u.gains?.length) {
      // After a roll, let the dice land before the cards pop up.
      const names = view.players.map((p) => p.name);
      const players = view.players;
      const show = () => showGains($('feed'), u.gains!, names, (seat) => cssColour(colourOf(players, seat)));
      if (rolled) setTimeout(show, 800);
      else show();
    }
    setClock(u.secondsLeft);
    log = [...u.log.slice().reverse(), ...log].slice(0, 30);
    $('menu').hidden = true;
    $('game').hidden = false;
    if (u.handover) {
      // Hide the previous player's cards until the next one has the device.
      board.show(null, null);
      openOverlay(null);
      $('tray').replaceChildren();
      $('panel').replaceChildren(el('p', { className: 'status' }, `Pass the device to ${view.players[view.you].name}`),
        button('Show my cards', () => session!.reveal!(), false, 'primary wide'));
      return;
    }
    redraw();
  },
  problem(message) {
    stealing = null;
    const toast = $('toast');
    toast.textContent = message;
    toast.hidden = false;
    setTimeout(() => (toast.hidden = true), 3500);
  },
};

// Worked out from the end time, so a slowed or sleeping tab does not drift.
setInterval(() => {
  const left = secondsLeft();
  const meta = document.querySelector('#panel .meta');
  if (meta && left !== undefined && view?.phase !== 'over') meta.textContent = meta.textContent!.replace(/\d+s left/, `${left}s left`);
}, 500);

function leave() {
  session?.close();
  session = null;
  view = null;
  resetMusic();
  endsAt = undefined;
  log = [];
  ui = freshPanel();
  openOverlay(null);
  setZoom(1);
  clearEffects($('stage'));
  $('feed').replaceChildren();
  $('tray').replaceChildren();
}

let devTokens = false;
let mapSize: MapSize = 'medium';

/** Kept between visits to the home screen; one per person on this device. */
let colours = assignColours([undefined, undefined, undefined, undefined]);

function showMenu() {
  leave();
  $('game').hidden = true;
  const menu = $('menu');
  menu.hidden = false;

  const tokenToggle = button('', () => { devTokens = !devTokens; labelToggle(); }, false, 'toggle');
  const labelToggle = () => {
    tokenToggle.textContent = `Dev token: ${devTokens ? 'Enabled' : 'Disabled'}`;
    tokenToggle.setAttribute('aria-pressed', String(devTokens));
  };
  labelToggle();
  let humans = '1';
  let bots = '3';
  const pickers = el('div', { className: 'pickers' });
  const drawPickers = () => pickers.replaceChildren(...Array.from({ length: Number(humans) }, (_, i) =>
    colourPicker(humans === '1' ? 'Your colour' : `Player ${i + 1} colour`, colours[i], (colour) => {
      // Picking someone else's colour swaps the two, so no two players match.
      const other = colours.indexOf(colour);
      if (other >= 0) colours[other] = colours[i];
      colours[i] = colour;
      drawPickers();
    })));
  drawPickers();
  const local = el('section', {}, el('h2', {}, 'Play on this device'),
    el('label', {}, 'People ', select(['1', '2', '3', '4'], humans, (v) => { humans = v; drawPickers(); })),
    pickers,
    el('label', {}, 'Bots ', select(['0', '1', '2', '3'], bots, (v) => (bots = v))),
    button('Start game', () => {
      const h = Number(humans);
      const b = Math.min(Number(bots), 4 - h);
      if (h + b < 2) return handlers.problem('A game needs at least two players');
      leave();
      session = localSession(h, b, handlers, colours.slice(0, h), devTokens, mapSize);
    }, false, 'primary wide'));

  const name = el('input', { placeholder: 'Your name', maxLength: 16 });
  const code = el('input', { placeholder: 'Room code (empty to create)', maxLength: 6, value: new URLSearchParams(location.search).get('room') ?? '' });
  const online = el('section', {}, el('h2', {}, 'Play online'), name, code,
    el('p', { className: 'meta' }, "Online you use Player 1's colour. You can change it in the room."),
    button('Create or join room', () => {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const room = code.value.toUpperCase() || Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => alphabet[n % alphabet.length]).join('');
      if (!/^[A-Z0-9]{6}$/.test(room)) return handlers.problem('Room codes have 6 letters or digits');
      leave();
      joinRoom(room, name.value, colours[0]);
    }, false, 'primary wide'));

  menu.replaceChildren(el('h1', {}, 'HexHell'), el('p', {}, 'Settle the island. Sail to the small islands. First to 12 points on their own turn wins.'),
    el('label', {}, 'Map size ', select([...MAP_SIZES], mapSize, (v) => (mapSize = v as MapSize), MAP_SIZE_NAME)),
    tokenToggle, el('p', { className: 'meta' }, 'When enabled, dev cards cost 3 tokens from blocker hits instead of resources. Online, the room creator’s map size and dev token settings apply.'), local,
    OFFLINE_ONLY ? el('p', { className: 'meta' }, 'Online rooms need the game server from the project download.') : online);
}

function joinRoom(code: string, name: string, colour: number) {
  const online: OnlineSession = onlineSession(SERVER, code, name, colour, devTokens, mapSize, {
    ...handlers,
    lobby(l) {
      let bots = '0';
      $('menu').replaceChildren(el('h1', {}, `Room ${l.code}`),
        el('p', {}, `Invite friends with this link: ${location.origin}${location.pathname}?room=${l.code}`),
        el('p', {}, `Map size: ${MAP_SIZE_NAME[l.mapSize]}`),
        el('p', {}, `Dev token: ${l.devTokens ? 'Enabled' : 'Disabled'}`),
        el('ul', {}, ...l.names.map((n, i) => {
          const dot = el('span', { className: 'dot' });
          dot.style.background = cssColour(l.colours[i]);
          return el('li', {}, dot, i === l.you ? `${n} (you)` : n);
        })),
        colourPicker('Your colour', l.colours[l.you], (c) => online.recolour(c), l.colours.filter((_, i) => i !== l.you)),
        l.you === 0
          ? el('section', {}, el('label', {}, 'Add bots ', select(['0', '1', '2', '3'], bots, (v) => (bots = v))),
              button('Start match', () => online.start(Number(bots)), false, 'primary wide'))
          : el('p', {}, 'Waiting for the host to start…'),
        button('Leave room', showMenu));
    },
  });
  session = online;
}

$('zoom-in').onclick = () => setZoom(zoom + 0.25);
$('zoom-out').onclick = () => setZoom(zoom - 0.25);
$('overlay').onclick = (e) => { if (e.target === e.currentTarget) openOverlay(null); };
addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay) openOverlay(null); });

document.body.append(volumeControl());
showMenu();
