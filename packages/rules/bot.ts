/** A simple greedy player. It only reads what a human in that seat could see. */
import { REPAIR_COSTS, COSTS } from './config';
import {
  repairSpots, affordable, canPay, capitalSpots, citySpots, isCrossing, isLandEdge, ownsRoute, roadSpots, shipSpots, spotIsOpen, blockerPenaltyDue, settlementSpots, setupEdges, setupVertices, tradeRatio, vertexValue, victimsAt, handSize,
} from './queries';
import { RESOURCES, type Command, type Cost, type Resource } from './types';
import type { PlayerView } from './view';

const best = <T>(items: T[], score: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>((top, item) => (top === undefined || score(item) > score(top) ? item : top), undefined);

/** Returns the seat's next command, or null when it has nothing to do. */
export function botCommand(view: PlayerView): Command | null {
  const seat = view.you;
  const hand = view.players[seat].hand!;
  if (view.phase === 'over') return null;

  if (view.phase === 'discard') {
    const owed = view.pendingDiscards[seat];
    if (!owed) return null;
    const left = { ...hand };
    const cards: Cost = {};
    for (let i = 0; i < owed; i++) {
      const r = best([...RESOURCES], (x) => left[x])!;
      left[r]--;
      cards[r] = (cards[r] ?? 0) + 1;
    }
    return { type: 'discard', cards };
  }

  const offer = view.offers[0];
  if (offer && offer.from !== seat && !offer.declined.includes(seat)) {
    // Accept only trades that gain cards we are low on and do not feed a leader.
    const good = canPay(hand, offer.want) && handSize(offer.give) >= handSize(offer.want) &&
      view.players[offer.from].points < 10 &&
      RESOURCES.every((r) => !offer.want[r] || hand[r] - offer.want[r]! >= 1);
    return { type: 'respondTrade', offerId: offer.id, accept: good };
  }
  if (view.turn !== seat) return null;

  if (view.phase === 'setup') {
    if (view.setupVertex === null) return { type: 'placeSetupSettlement', vertex: best(setupVertices(view), (v) => vertexValue(view, v))! };
    const reach = (e: number) => {
      const edge = view.board.edges[e];
      const far = edge.a === view.setupVertex ? edge.b : edge.a;
      return Math.max(...view.board.vertices[far].neighbors.filter((n) => n !== view.setupVertex).map((n) => vertexValue(view, n)));
    };
    return { type: 'placeSetupRoad', edge: best(setupEdges(view), reach)! };
  }
  if (view.phase === 'order' || view.phase === 'roll') return { type: 'roll' };

  if (view.phase === 'blocker') {
    const sizes = view.players.map((p) => p.cards);
    const tile = best(view.board.tiles.filter((t) => t.island !== null && t.id !== view.blocker), (t) =>
      t.vertices.reduce((sum, v) => {
        const b = view.buildings[v];
        if (!b) return sum;
        const weight = (b.kind === 'settlement' ? 1 : 2) * (6 - Math.abs(7 - (t.number ?? 7 + 6)));
        return sum + (b.seat === seat ? -3 : 1) * Math.max(weight, 0) * (1 + view.players[b.seat].points / 10);
      }, 0))!;
    const victim = best(victimsAt(view, tile.id, seat, sizes), (s) => view.players[s].points) ?? null;
    const discard = view.devTokens && blockerPenaltyDue(view, seat, tile.id, handSize(hand)) ? best([...RESOURCES], (r) => hand[r]) : undefined;
    return { type: 'moveBlocker', tile: tile.id, victim, discard };
  }

  const can = affordable(hand);
  const broken = repairSpots(view, seat).find((v) => canPay(hand, REPAIR_COSTS[view.buildings[v].kind]));
  if (broken !== undefined) return { type: 'repair', vertex: broken };
  const capital = best(capitalSpots(view, seat), (v) => vertexValue(view, v));
  if (can.capital && capital !== undefined) return { type: 'buildCapital', vertex: capital };
  const city = best(citySpots(view, seat), (v) => vertexValue(view, v));
  if (can.city && city !== undefined) return { type: 'buildCity', vertex: city };
  const spots = settlementSpots(view, seat);
  const spot = best(spots, (v) => spotScore(view, v));
  if (can.settlement && spot !== undefined) return { type: 'buildSettlement', vertex: spot };
  // Extend toward the next site when there is nowhere to settle, or with spare materials.
  const route = nextRoute(view);
  if (route && can[route.kind] && (spot === undefined || (hand.wood > 2 && hand[route.kind === 'road' ? 'clay' : 'fleece'] > 2))) {
    return { type: route.kind === 'road' ? 'buildRoad' : 'buildShip', edge: route.edge };
  }

  // Trade surplus with the bank toward the next goal.
  const goal: Cost = spot !== undefined ? COSTS.settlement
    : city !== undefined ? COSTS.city
    : capital !== undefined ? COSTS.capital
    : COSTS[route?.kind ?? 'road'];
  const lacking = RESOURCES.find((r) => hand[r] < (goal[r] ?? 0) && view.bank[r] > 0);
  const surplus = RESOURCES.find((r: Resource) => hand[r] - (goal[r] ?? 0) >= tradeRatio(view, seat, r));
  if (lacking && surplus) return { type: 'bankTrade', give: surplus, get: lacking };
  return { type: 'endTurn' };
}

/** Corner value, with a bonus for the first foothold on a small island. */
function spotScore(view: PlayerView, v: number): number {
  const island = view.board.vertices[v].tiles.map((t) => view.board.tiles[t].island).find((i) => i !== null && i > 0);
  const settled = Object.entries(view.buildings).some(
    ([u, b]) => b.seat === view.you && view.board.vertices[Number(u)].tiles.some((t) => view.board.tiles[t].island === island));
  return vertexValue(view, v) + (island && !settled ? 6 : 0);
}

/** Breadth-first search from our network to the most attractive open corner; returns the first step. */
function nextRoute(view: PlayerView): { kind: 'road' | 'ship'; edge: number } | null {
  const seat = view.you;
  const legal = { road: new Set(roadSpots(view, seat)), ship: new Set(shipSpots(view, seat)) };
  const queue: { v: number; steps: number; first: { kind: 'road' | 'ship'; edge: number } | null }[] = [];
  const seen = new Set<number>();
  for (const vertex of view.board.vertices) {
    const building = view.buildings[vertex.id];
    if (building ? building.seat !== seat : !vertex.edges.some((e) => ownsRoute(view, e, seat))) continue;
    queue.push({ v: vertex.id, steps: 0, first: null });
    seen.add(vertex.id);
  }
  let found: { kind: 'road' | 'ship'; edge: number } | null = null;
  let top = 0;
  for (let i = 0; i < queue.length; i++) {
    const { v, steps, first } = queue[i];
    if (first && spotIsOpen(view, v)) {
      const score = spotScore(view, v) / (steps + 1);
      if (score > top && legal[first.kind].has(first.edge)) {
        top = score;
        found = first;
      }
    }
    if (steps >= 6 || (view.buildings[v] && view.buildings[v].seat !== seat)) continue;
    for (const e of view.board.vertices[v].edges) {
      if (view.roads[e] !== undefined || view.ships[e] !== undefined) continue;
      const kind = isLandEdge(view, e) ? 'road' : isCrossing(view, e) ? 'ship' : null;
      if (!kind) continue;
      const edge = view.board.edges[e];
      const next = edge.a === v ? edge.b : edge.a;
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push({ v: next, steps: steps + 1, first: first ?? { kind, edge: e } });
    }
  }
  return found;
}

/** What happens when a connected player runs out of time: the least the rules require. */
export function timeoutCommand(view: PlayerView): Command | null {
  if (view.turn === view.you && (view.phase === 'order' || view.phase === 'roll')) return { type: 'roll' };
  if (view.turn === view.you && view.phase === 'main') return { type: 'endTurn' };
  if (view.phase === 'setup' || view.phase === 'discard' || view.phase === 'blocker') return botCommand(view);
  return null;
}
