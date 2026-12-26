import { generateBoard } from './board';
import { assignColours, type MapSize, BANK_PER_RESOURCE, COSTS, HAND_LIMIT, LONGEST_ROAD_MIN, MAX_OFFERS_PER_TURN, REPAIR_COSTS, RESOURCE_NAME, RULESET, TERRAIN_RESOURCE, TOKENS_PER_DEV, WIN_POINTS } from './config';
import {
  airfieldSpots, hasAirfield, isBroken, brokenSpots, blockerPenaltyDue, repairSpots, targetSpots, canPay, capitalSpots, citySpots, shipSpots, emptyHand, handSize, points, roadLength, roadSpots, settlementSpots, setupEdges, setupVertices, tradeRatio, victimsAt,
} from './queries';
import { DEV_CARDS, RESOURCES, type DevCard, type Command, type Cost, type GameEvent, type GameState, type Player, type Resource, type Rng } from './types';

export type Result = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };

export function createGame(names: string[], rng: Rng, wanted: unknown[] = [], devTokens = false, mapSize: MapSize = 'medium'): GameState {
  if (names.length < 2 || names.length > 4) throw new Error('This version supports 2 to 4 players');
  const board = generateBoard(rng, mapSize);
  const colours = assignColours(names.map((_, seat) => wanted[seat]));
  const bank = emptyHand();
  for (const r of RESOURCES) bank[r] = BANK_PER_RESOURCE;
  return {
    version: 0, ruleset: RULESET, devTokens, board,
    players: names.map((name, seat) => ({ seat, name, colour: colours[seat], hand: emptyHand(), dev: [], fresh: [], guards: 0, missiles: 0, tokens: 0 })),
    deck: DEV_CARDS.flatMap((c) => Array<DevCard>({ guard: 14, road: 2, bounty: 2, embargo: 2, builder: 2, monument: 5 }[c]).fill(c)),
    devPlayed: false, launched: false, freeRoads: 0, returnPhase: 'main', strongestWatch: null,
    bank, buildings: {}, roads: {}, ships: {},
    blocker: board.tiles.find((t) => t.terrain === 'desert')!.id,
    phase: 'order', opening: { rolls: names.map(() => []), waiting: names.map((_, seat) => seat) }, turn: 0, turnNumber: 0, setupStep: 0, setupVertex: null, dice: null,
    pendingDiscards: {}, offers: [], offersThisTurn: 0, nextOfferId: 1, longestRoad: null, winner: null,
  };
}

/** Snake order of places in the turn order: 0,1,2,3,3,2,1,0. */
export const setupSeat = (step: number, n: number): number => (step < n ? step : 2 * n - 1 - step);

/** Seats from first to last. */
export const turnOrder = (s: Pick<GameState, 'order'> & { players: unknown[] }): number[] => s.order ?? s.players.map((_, seat) => seat);

/** Compares two seats' opening totals, higher first. Zero means they are still tied. */
function compareRolls(a: number[], b: number[]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return b[i] - a[i];
  return 0;
}

/** One player's opening roll. When everyone due has rolled, tied players roll again. */
function rollForOrder(state: GameState, seat: number, total: number, events: GameEvent[]) {
  const { rolls, waiting } = state.opening!;
  rolls[seat].push(total);
  waiting.shift();
  events.push({ text: `${state.players[seat].name} rolled ${total} for turn order` });
  if (!waiting.length) {
    const seats = state.players.map((p) => p.seat);
    const tied = seats.filter((a) => seats.some((b) => a !== b && compareRolls(rolls[a], rolls[b]) === 0));
    if (tied.length) {
      waiting.push(...tied);
      events.push({ text: `Tie! ${tied.map((s) => state.players[s].name).join(', ')} roll again` });
    } else {
      state.order = seats.sort((a, b) => compareRolls(rolls[a], rolls[b]));
      state.phase = 'setup';
      events.push({ text: `Turn order: ${state.order.map((s) => state.players[s].name).join(', ')}` });
    }
  }
  state.turn = waiting[0] ?? state.order![0];
}

class Rejected extends Error {}
function need(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Rejected(message);
}

/** Validates a command and returns the new state. The input state is never changed. */
export function apply(current: GameState, seat: number, command: Command, rng: Rng): Result {
  try {
    const state = structuredClone(current);
    const events: GameEvent[] = [];
    run(state, seat, command, rng, events);
    checkWinner(state, events);
    state.version++;
    return { ok: true, state, events };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.message };
    throw error;
  }
}

/** Accepts only well-formed card bundles: known resources, positive whole numbers. */
function cleanCards(input: unknown): Cost {
  need(typeof input === 'object' && input !== null, 'Invalid cards');
  const out: Cost = {};
  for (const [key, value] of Object.entries(input)) {
    need((RESOURCES as readonly string[]).includes(key), 'Unknown resource');
    need(Number.isInteger(value) && (value as number) >= 0 && (value as number) <= BANK_PER_RESOURCE, 'Invalid amount');
    if (value) out[key as Resource] = value as number;
  }
  return out;
}

function move(from: Record<Resource, number>, to: Record<Resource, number>, cards: Cost) {
  for (const r of RESOURCES) {
    from[r] -= cards[r] ?? 0;
    to[r] += cards[r] ?? 0;
  }
}

function pay(state: GameState, player: Player, cost: Cost) {
  if (state.admin === player.seat) return;
  need(canPay(player.hand, cost), 'Not enough resources');
  move(player.hand, state.bank, cost);
}

function run(state: GameState, seat: number, command: Command, rng: Rng, events: GameEvent[]) {
  const player = state.players[seat];
  need(player, 'Unknown player');
  need(state.phase !== 'over', 'The game is over');
  const name = player.name;
  const myTurn = () => need(seat === state.turn, 'It is not your turn');
  const inMain = () => {
    myTurn();
    need(state.phase === 'main', 'You cannot do that right now');
  };

  switch (command.type) {
    case 'placeSetupSettlement': {
      myTurn();
      need(state.phase === 'setup' && state.setupVertex === null, 'You cannot place a settlement now');
      need(setupVertices(state).includes(command.vertex), 'That spot is not available');
      state.buildings[command.vertex] = { seat, kind: 'settlement' };
      state.setupVertex = command.vertex;
      state.dice = null; // clear the last opening roll
      if (state.setupStep >= state.players.length) {
        const cards: Cost = {};
        for (const t of state.board.vertices[command.vertex].tiles) {
          const r = TERRAIN_RESOURCE[state.board.tiles[t].terrain];
          if (r) cards[r] = (cards[r] ?? 0) + 1;
        }
        move(state.bank, player.hand, cards);
        events.push({ text: `${name} founded a settlement`, gains: [{ seat, cards }] });
      } else events.push({ text: `${name} founded a settlement` });
      return;
    }
    case 'placeSetupRoad': {
      myTurn();
      need(state.phase === 'setup' && setupEdges(state).includes(command.edge), 'That road is not available');
      state.roads[command.edge] = seat;
      state.setupVertex = null;
      state.setupStep++;
      if (state.setupStep === 2 * state.players.length) {
        state.phase = 'roll';
        state.turn = turnOrder(state)[0];
        state.turnNumber = 1;
      } else {
        state.turn = turnOrder(state)[setupSeat(state.setupStep, state.players.length)];
      }
      return;
    }
    case 'roll': {
      myTurn();
      need(state.phase === 'roll' || state.phase === 'order', 'You already rolled');
      const dice: [number, number] = [rng(6) + 1, rng(6) + 1];
      const total = dice[0] + dice[1];
      state.dice = dice;
      if (state.phase === 'order') return rollForOrder(state, seat, total, events);
      events.push({ text: `${name} rolled ${total}` });
      recordRoll(state, seat, total);
      if (total !== 7) {
        produce(state, total, events);
        state.phase = 'main';
        return;
      }
      for (const p of state.players) {
        const size = handSize(p.hand);
        if (size > HAND_LIMIT) state.pendingDiscards[p.seat] = Math.floor(size / 2);
      }
      state.phase = Object.keys(state.pendingDiscards).length ? 'discard' : 'blocker';
      return;
    }
    case 'discard': {
      const owed = state.pendingDiscards[seat];
      need(state.phase === 'discard' && owed, 'You have nothing to discard');
      const cards = cleanCards(command.cards);
      need(handSize(cards) === owed, `Discard exactly ${owed} cards`);
      pay(state, player, cards);
      delete state.pendingDiscards[seat];
      events.push({ text: `${name} discarded ${owed} cards` });
      if (!Object.keys(state.pendingDiscards).length) state.phase = 'blocker';
      return;
    }
    case 'moveBlocker': {
      myTurn();
      need(state.phase === 'blocker', 'You cannot move the blocker now');
      need(state.board.tiles[command.tile]?.island != null && command.tile !== state.blocker, 'Choose a different tile');
      state.blocker = command.tile;
      const after = state.returnPhase;
      state.returnPhase = 'main';
      if (state.devTokens) awardTokens(state, player, command.tile, command.discard, events);
      const victims = victimsAt(state, command.tile, seat, state.players.map((p) => handSize(p.hand)));
      if (victims.length) {
        need(command.victim !== null && victims.includes(command.victim), 'Choose who to take a card from');
        const victim = state.players[command.victim];
        const cards = RESOURCES.flatMap((r) => Array<Resource>(victim.hand[r]).fill(r));
        const taken = cards[rng(cards.length)];
        move(victim.hand, player.hand, { [taken]: 1 });
        statsOf(state).robbed[victim.seat]++;
        events.push({
          text: `${name} moved the blocker and took a card from ${victim.name}`,
          secret: { seats: [seat, victim.seat], text: `${name} moved the blocker and took 1 ${RESOURCE_NAME[taken]} from ${victim.name}`, gains: [{ seat, cards: { [taken]: 1 } }] },
        });
      } else {
        events.push({ text: `${name} moved the blocker` });
      }
      state.phase = after;
      return;
    }
    case 'buildRoad': {
      myTurn();
      need(state.phase === 'main' || (state.phase === 'roll' && state.freeRoads > 0), 'You cannot do that right now');
      need(roadSpots(state, seat).includes(command.edge), 'You cannot build a road there');
      if (state.freeRoads > 0) state.freeRoads--;
      else pay(state, player, COSTS.road);
      state.roads[command.edge] = seat;
      events.push({ text: `${name} built a road` });
      updateLongestRoad(state, events);
      return;
    }
    case 'buildSettlement': {
      inMain();
      need(settlementSpots(state, seat).includes(command.vertex), 'You cannot build a settlement there');
      pay(state, player, COSTS.settlement);
      state.buildings[command.vertex] = { seat, kind: 'settlement' };
      events.push({ text: `${name} built a settlement` });
      updateLongestRoad(state, events); // may cut an opponent's road
      return;
    }
    case 'buildCity': {
      inMain();
      need(citySpots(state, seat).includes(command.vertex), 'You cannot build a city there');
      pay(state, player, COSTS.city);
      state.buildings[command.vertex] = { seat, kind: 'city' };
      events.push({ text: `${name} built a city` });
      return;
    }
    case 'buildShip': {
      inMain();
      need(shipSpots(state, seat).includes(command.edge), 'You cannot build a ship there');
      pay(state, player, COSTS.ship);
      state.ships[command.edge] = seat;
      events.push({ text: `${name} launched a ship` });
      updateLongestRoad(state, events);
      return;
    }
    case 'buildCapital': {
      inMain();
      need(capitalSpots(state, seat).includes(command.vertex), 'You cannot build a capital there');
      pay(state, player, COSTS.capital);
      state.buildings[command.vertex] = { seat, kind: 'capital' };
      events.push({ text: `${name} raised a capital` });
      return;
    }
    case 'bankTrade': {
      inMain();
      const { give, get } = command;
      need(RESOURCES.includes(give) && RESOURCES.includes(get) && give !== get, 'Invalid trade');
      const count = command.count ?? 1;
      need(Number.isInteger(count) && count >= 1 && count <= BANK_PER_RESOURCE, 'Invalid amount');
      const paid = tradeRatio(state, seat, give) * count;
      need(state.bank[get] >= count, `The bank does not have ${count} ${RESOURCE_NAME[get]}`);
      pay(state, player, { [give]: paid });
      move(state.bank, player.hand, { [get]: count });
      events.push({ text: `${name} traded ${paid} ${RESOURCE_NAME[give]} for ${count} ${RESOURCE_NAME[get]}`, gains: [{ seat, cards: { [get]: count } }] });
      return;
    }
    case 'offerTrade': {
      inMain();
      need(state.offersThisTurn < MAX_OFFERS_PER_TURN, 'No more offers this turn');
      const give = cleanCards(command.give);
      const want = cleanCards(command.want);
      need(handSize(give) > 0 && handSize(want) > 0, 'An offer needs cards on both sides');
      need(RESOURCES.every((r) => !(give[r] && want[r])), 'Cannot swap a resource for itself');
      need(canPay(player.hand, give), 'You do not have those cards');
      state.offers = [{ id: state.nextOfferId++, from: seat, give, want, declined: [] }];
      state.offersThisTurn++;
      events.push({ text: `${name} offers a trade` });
      return;
    }
    case 'respondTrade': {
      const offer = state.offers.find((o) => o.id === command.offerId);
      need(offer && state.phase === 'main', 'That offer is gone');
      need(seat !== offer.from && !offer.declined.includes(seat), 'You cannot answer this offer');
      if (!command.accept) {
        offer.declined.push(seat);
        if (offer.declined.length === state.players.length - 1) state.offers = [];
        return;
      }
      const from = state.players[offer.from];
      need(canPay(player.hand, offer.want), 'You do not have the cards they want');
      need(canPay(from.hand, offer.give), `${from.name} no longer has those cards`);
      move(player.hand, from.hand, offer.want);
      move(from.hand, player.hand, offer.give);
      state.offers = [];
      events.push({ text: `${name} traded with ${from.name}`, gains: [{ seat, cards: offer.give }, { seat: from.seat, cards: offer.want }] });
      return;
    }
    case 'cancelTrade': {
      inMain();
      state.offers = state.offers.filter((o) => o.id !== command.offerId);
      return;
    }
    case 'endTurn': {
      inMain();
      state.offers = [];
      state.offersThisTurn = 0;
      player.dev.push(...player.fresh);
      player.fresh = [];
      state.devPlayed = false;
      state.launched = false;
      state.freeRoads = 0;
      state.dice = null;
      const order = turnOrder(state);
      state.turn = order[(order.indexOf(state.turn) + 1) % order.length];
      state.turnNumber++;
      state.phase = 'roll';
      return;
    }
    case 'buildAirfield': {
      inMain();
      need(airfieldSpots(state, seat).includes(command.vertex), 'You cannot build an airfield there');
      pay(state, player, COSTS.airfield);
      state.buildings[command.vertex] = { seat, kind: 'airfield' };
      events.push({ text: `${name} built an airfield` });
      return;
    }
    case 'buildMissile': {
      inMain();
      need(hasAirfield(state, seat), 'You need a working airfield');
      pay(state, player, COSTS.missile);
      player.missiles++;
      events.push({ text: `${name} built a missile` });
      return;
    }
    case 'launchMissile': {
      inMain();
      need(player.missiles > 0 && hasAirfield(state, seat), 'You need a missile and a working airfield');
      need(!state.launched || state.admin === seat, 'Only one launch per turn');
      need(targetSpots(state, seat).includes(command.vertex), 'You cannot target that');
      const target = state.buildings[command.vertex];
      target.hits = (target.hits ?? 0) + 1;
      player.missiles--;
      state.launched = true;
      events.push({ text: `${name} ${isBroken(target) ? 'broke' : 'damaged'} the ${target.kind} of ${state.players[target.seat].name}` });
      return;
    }
    case 'repair': {
      inMain();
      need(repairSpots(state, seat).includes(command.vertex), 'Nothing to repair there');
      const building = state.buildings[command.vertex];
      pay(state, player, REPAIR_COSTS[building.kind]);
      delete building.hits;
      events.push({ text: `${name} repaired a ${building.kind}` });
      return;
    }
    case 'buyDev': {
      inMain();
      need(state.deck.length, 'No development cards are left');
      if (!state.devTokens) pay(state, player, COSTS.dev);
      else if (state.admin !== seat) {
        need((player.tokens ?? 0) >= TOKENS_PER_DEV, `You need ${TOKENS_PER_DEV} dev tokens`);
        player.tokens! -= TOKENS_PER_DEV;
      }
      const [card] = state.deck.splice(rng(state.deck.length), 1);
      player.fresh.push(card);
      events.push({ text: `${name} bought a development card`, secret: { seats: [seat], text: `You drew: ${card === 'road' ? 'road crew' : card}` } });
      return;
    }
    case 'playDev': {
      myTurn();
      need(state.phase === 'roll' || state.phase === 'main', 'You cannot play a card right now');
      need(!state.devPlayed || state.admin === seat, 'Only one development card per turn');
      const at = player.dev.indexOf(command.card);
      need(at >= 0 && command.card !== 'monument', 'You cannot play that card');
      const picks = Array.isArray(command.picks) ? command.picks : [];
      need(picks.every((r) => RESOURCES.includes(r)), 'Unknown resource');
      if (command.card === 'guard') {
        player.guards++;
        state.returnPhase = state.phase;
        state.phase = 'blocker';
        if (player.guards > (state.strongestWatch?.count ?? 2)) state.strongestWatch = { seat, count: player.guards };
      } else if (command.card === 'road') {
        need(roadSpots(state, seat).length, 'You have nowhere to build a road');
        state.freeRoads = 2;
      } else if (command.card === 'bounty') {
        need(picks.length === 2, 'Choose two cards');
        for (const r of picks) {
          need(state.bank[r] > 0, `The bank has no ${RESOURCE_NAME[r]} left`);
          move(state.bank, player.hand, { [r]: 1 });
        }
      } else if (command.card === 'builder') {
        need(command.vertex !== undefined && brokenSpots(state, seat).includes(command.vertex), 'Choose one of your broken structures');
        delete state.buildings[command.vertex].hits;
      } else {
        need(picks.length === 1, 'Name one resource');
        const r = picks[0];
        for (const other of state.players) if (other !== player && other.hand[r]) move(other.hand, player.hand, { [r]: other.hand[r] });
      }
      player.dev.splice(at, 1);
      state.devPlayed = true;
      const detail = command.card === 'embargo' ? ` on ${RESOURCE_NAME[picks[0]]}`
        : command.card === 'builder' ? ` and rebuilt a ${state.buildings[command.vertex!].kind}` : '';
      events.push({ text: `${name} played ${command.card === 'road' ? 'road crew' : command.card}${detail}` });
      return;
    }
    default:
      need(false, 'Unknown command');
  }
}

/**
 * Everyone with a building on the blocked tile earns one token. Blocking yourself
 * earns two, for the price of one resource card; with no cards it earns nothing.
 */
function awardTokens(state: GameState, mover: Player, tile: number, discard: Resource | undefined, events: GameEvent[]) {
  const owners = new Set(state.board.tiles[tile].vertices.flatMap((v) => state.buildings[v]?.seat ?? []));
  for (const seat of owners) {
    const owner = state.players[seat];
    let gained = 1;
    if (owner === mover) {
      if (!blockerPenaltyDue(state, seat, tile, handSize(owner.hand))) continue;
      need(discard && RESOURCES.includes(discard) && owner.hand[discard] > 0, 'Choose a card to discard');
      move(owner.hand, state.bank, { [discard]: 1 });
      gained = 2;
    }
    owner.tokens = (owner.tokens ?? 0) + gained;
    events.push({ text: `${owner.name} got ${gained} dev token${gained > 1 ? 's and discarded 1 card' : ''}` });
  }
}

/** If the bank cannot pay everyone owed a resource, nobody gets it (unless only one is owed). */
function statsOf(state: GameState) {
  const zeros = () => state.players.map(() => 0);
  return (state.stats ??= { rolls: [], harvested: zeros(), expected: zeros(), robbed: zeros(), blocked: zeros() });
}

/** Logs the roll, each seat's average yield for it, and what the blocker held back. */
function recordRoll(state: GameState, seat: number, total: number) {
  const stats = statsOf(state);
  stats.rolls.push({ seat, total });
  for (const tile of state.board.tiles) {
    if (!TERRAIN_RESOURCE[tile.terrain] || tile.number === null) continue;
    for (const v of tile.vertices) {
      const b = state.buildings[v];
      if (!b || isBroken(b)) continue;
      const n = b.kind === 'city' || b.kind === 'capital' ? 2 : 1;
      stats.expected[b.seat] += (n * (6 - Math.abs(7 - tile.number))) / 36;
      if (tile.number === total && tile.id === state.blocker) stats.blocked[b.seat] += n;
    }
  }
}

function produce(state: GameState, total: number, events: GameEvent[]) {
  const owed = state.players.map(() => emptyHand());
  for (const tile of state.board.tiles) {
    const r = TERRAIN_RESOURCE[tile.terrain];
    if (!r || tile.number !== total || tile.id === state.blocker) continue;
    for (const v of tile.vertices) {
      const b = state.buildings[v];
      if (b && !isBroken(b)) owed[b.seat][r] += b.kind === 'city' || b.kind === 'capital' ? 2 : 1;
    }
  }
  for (const r of RESOURCES) {
    const claimants = owed.filter((h) => h[r] > 0);
    const demand = claimants.reduce((n, h) => n + h[r], 0);
    if (demand > state.bank[r]) {
      if (claimants.length > 1) {
        claimants.forEach((h) => (h[r] = 0));
        events.push({ text: `The bank is short of ${RESOURCE_NAME[r]}` });
      } else claimants[0][r] = state.bank[r];
    }
  }
  owed.forEach((cards, seat) => {
    if (!handSize(cards)) return;
    statsOf(state).harvested[seat] += handSize(cards);
    move(state.bank, state.players[seat].hand, cards);
    const list = RESOURCES.filter((r) => cards[r]).map((r) => `${cards[r]} ${RESOURCE_NAME[r]}`).join(', ');
    events.push({ text: `${state.players[seat].name} received ${list}`, gains: [{ seat, cards }] });
  });
}

function updateLongestRoad(state: GameState, events: GameEvent[]) {
  const lengths = state.players.map((p) => roadLength(state, p.seat));
  const best = Math.max(...lengths);
  const holder = state.longestRoad?.seat;
  let next: GameState['longestRoad'] = null;
  if (best >= LONGEST_ROAD_MIN) {
    const leaders = lengths.flatMap((l, seat) => (l === best ? [seat] : []));
    // The holder keeps it on a tie; a tie between others awards nobody.
    if (holder !== undefined && leaders.includes(holder)) next = { seat: holder, length: best };
    else if (leaders.length === 1) next = { seat: leaders[0], length: best };
  }
  if (next && next.seat !== holder) events.push({ text: `${state.players[next.seat].name} now has the longest road` });
  state.longestRoad = next;
}

const monuments = (p: Player) => [...p.dev, ...p.fresh].filter((c) => c === 'monument').length;

/** You can only win on your own turn. */
function checkWinner(state: GameState, events: GameEvent[]) {
  if (state.phase === 'setup' || state.phase === 'over' || points(state, state.turn) + monuments(state.players[state.turn]) < WIN_POINTS) return;
  state.phase = 'over';
  state.winner = state.turn;
  state.offers = [];
  events.push({ text: `${state.players[state.turn].name} wins` });
}
