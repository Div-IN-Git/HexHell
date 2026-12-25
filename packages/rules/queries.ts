import type { Building } from './types';
/** Read-only rule questions. They work on the full state and on a player's filtered view. */
import { COSTS, HITS, LIMITS, LONGEST_ROAD_POINTS, TERRAIN_RESOURCE } from './config';
import { pips } from './board';
import { RESOURCES, type Cost, type GameState, type Hand, type Resource } from './types';

export type PublicState = Pick<GameState, 'board' | 'buildings' | 'roads' | 'ships' | 'longestRoad' | 'strongestWatch' | 'blocker' | 'setupVertex' | 'admin'>;

export const emptyHand = (): Hand => ({ wood: 0, clay: 0, wheat: 0, iron: 0, fleece: 0, copper: 0, coal: 0 });
export const handSize = (hand: Cost): number => RESOURCES.reduce((n, r) => n + (hand[r] ?? 0), 0);
export const canPay = (hand: Hand, cost: Cost): boolean => RESOURCES.every((r) => hand[r] >= (cost[r] ?? 0));

export type Piece = 'road' | 'ship' | 'settlement' | 'city' | 'capital' | 'airfield';

export const countPieces = (s: PublicState, seat: number, kind: Piece): number =>
  kind === 'road' || kind === 'ship'
    ? Object.values(kind === 'road' ? s.roads : s.ships).filter((o) => o === seat).length
    : Object.values(s.buildings).filter((b) => b.seat === seat && b.kind === kind).length;

/** Small islands where this seat has at least one building. */
export const islandsSettled = (s: PublicState, seat: number): number =>
  new Set(
    Object.entries(s.buildings)
      .filter(([, b]) => b.seat === seat && !isBroken(b))
      .flatMap(([v]) => s.board.vertices[Number(v)].tiles.map((t) => s.board.tiles[t].island))
      .filter((island): island is number => island !== null && island > 0),
  ).size;

export const isBroken = (b: Building): boolean => (b.hits ?? 0) >= HITS[b.kind];
const ownSpots = (s: PublicState, keep: (b: Building) => boolean): number[] =>
  Object.entries(s.buildings).filter(([, b]) => keep(b)).map(([v]) => Number(v));
export const airfieldSpots = (s: PublicState, seat: number): number[] =>
  s.admin !== seat && countPieces(s, seat, 'airfield') >= LIMITS.airfield ? [] : ownSpots(s, (b) => b.seat === seat && b.kind === 'settlement' && !b.hits);
/** A player's last working building can be damaged, but never broken. */
export const targetSpots = (s: PublicState, seat: number): number[] => {
  const working = (owner: number) => Object.values(s.buildings).filter((b) => b.seat === owner && !isBroken(b)).length;
  return ownSpots(s, (b) => b.seat !== seat && !isBroken(b) && (working(b.seat) > 1 || (b.hits ?? 0) + 1 < HITS[b.kind]));
};
export const repairSpots = (s: PublicState, seat: number): number[] => ownSpots(s, (b) => b.seat === seat && !!b.hits);
/** Builder card targets: your own structures that are fully broken. */
export const brokenSpots = (s: PublicState, seat: number): number[] => ownSpots(s, (b) => b.seat === seat && isBroken(b));
export const hasAirfield = (s: PublicState, seat: number): boolean =>
  Object.values(s.buildings).some((b) => b.seat === seat && b.kind === 'airfield' && !isBroken(b));

export function points(s: PublicState, seat: number): number {
  return (
    Object.values(s.buildings).filter((b) => b.seat === seat).reduce((n, b) =>
      // The airfield penalty stays even when it is broken.
      n + (b.kind === 'airfield' ? -2 : isBroken(b) ? 0 : { settlement: 1, city: 2, capital: 3 }[b.kind]), 0) +
    islandsSettled(s, seat) + (s.longestRoad?.seat === seat ? LONGEST_ROAD_POINTS : 0) +
    (s.strongestWatch?.seat === seat ? 2 : 0)
  );
}

const touches = (s: PublicState, v: number, island?: number) =>
  s.board.vertices[v].tiles.some((t) => (island === undefined ? s.board.tiles[t].island !== null : s.board.tiles[t].island === island));
/** Roads need land beside them. */
export const isLandEdge = (s: PublicState, e: number): boolean => s.board.edges[e].tiles.some((t) => s.board.tiles[t].island !== null);

/** Which landmass a corner sits on, or null out at sea. A corner never touches two. */
const landmass = (s: PublicState, v: number): number | null =>
  s.board.vertices[v].tiles.map((t) => s.board.tiles[t].island).find((i) => i !== null) ?? null;

/** A ship goes only on an open-water edge whose two ends are on different landmasses. */
export const isCrossing = (s: PublicState, e: number): boolean => {
  if (isLandEdge(s, e)) return false;
  const { a, b } = s.board.edges[e];
  const from = landmass(s, a), to = landmass(s, b);
  return from !== null && to !== null && from !== to;
};
const taken = (s: PublicState, e: number) => s.roads[e] !== undefined || s.ships[e] !== undefined;
export const ownsRoute = (s: PublicState, e: number, seat: number): boolean => s.roads[e] === seat || s.ships[e] === seat;

/** A land corner with no building on it or on any adjacent corner. */
export const spotIsOpen = (s: PublicState, v: number): boolean =>
  touches(s, v) && !s.buildings[v] && s.board.vertices[v].neighbors.every((n) => !s.buildings[n]);

/** Everyone starts on the main island. */
export const setupVertices = (s: PublicState): number[] =>
  s.board.vertices.filter((v) => touches(s, v.id, 0) && spotIsOpen(s, v.id)).map((v) => v.id);
export const setupEdges = (s: PublicState): number[] =>
  s.setupVertex === null ? [] : s.board.vertices[s.setupVertex].edges.filter((e) => !taken(s, e) && isLandEdge(s, e));

/** Roads and ships form one network: either can extend from the other. */
function routeSpots(s: PublicState, seat: number, kind: 'road' | 'ship'): number[] {
  if (s.admin !== seat && countPieces(s, seat, kind) >= LIMITS[kind]) return [];
  const fits = kind === 'road' ? isLandEdge : isCrossing;
  const connects = (v: number) => {
    const building = s.buildings[v];
    if (building) return building.seat === seat; // an enemy building blocks the way through
    return s.board.vertices[v].edges.some((e) => ownsRoute(s, e, seat));
  };
  return s.board.edges.filter((e) => !taken(s, e.id) && fits(s, e.id) && (connects(e.a) || connects(e.b))).map((e) => e.id);
}
export const roadSpots = (s: PublicState, seat: number): number[] => routeSpots(s, seat, 'road');
export const shipSpots = (s: PublicState, seat: number): number[] => routeSpots(s, seat, 'ship');

export function settlementSpots(s: PublicState, seat: number): number[] {
  if (s.admin !== seat && countPieces(s, seat, 'settlement') >= LIMITS.settlement) return [];
  return s.board.vertices
    .filter((v) => spotIsOpen(s, v.id) && v.edges.some((e) => ownsRoute(s, e, seat)))
    .map((v) => v.id);
}

export function capitalSpots(s: PublicState, seat: number): number[] {
  if (s.admin !== seat && countPieces(s, seat, 'capital') >= LIMITS.capital) return [];
  return Object.entries(s.buildings).filter(([, b]) => b.seat === seat && b.kind === 'city' && !b.hits).map(([v]) => Number(v));
}

export function citySpots(s: PublicState, seat: number): number[] {
  if (s.admin !== seat && countPieces(s, seat, 'city') >= LIMITS.city) return [];
  return Object.entries(s.buildings).filter(([, b]) => b.seat === seat && b.kind === 'settlement' && !b.hits).map(([v]) => Number(v));
}

export const affordable = (hand: Hand) => ({
  road: canPay(hand, COSTS.road),
  settlement: canPay(hand, COSTS.settlement),
  city: canPay(hand, COSTS.city),
  ship: canPay(hand, COSTS.ship),
  capital: canPay(hand, COSTS.capital),
  dev: canPay(hand, COSTS.dev),
  airfield: canPay(hand, COSTS.airfield),
  missile: canPay(hand, COSTS.missile),
});

export function tradeRatio(s: PublicState, seat: number, give: Resource): number {
  let ratio = 4;
  for (const harbour of s.board.harbours) {
    const edge = s.board.edges[harbour.edge];
    if (s.buildings[edge.a]?.seat !== seat && s.buildings[edge.b]?.seat !== seat) continue;
    if (harbour.resource === give) return 2;
    if (harbour.resource === null) ratio = 3;
  }
  return ratio;
}

export const victimsAt = (s: PublicState, tile: number, mover: number, handSizes: number[]): number[] => [
  ...new Set(
    s.board.tiles[tile].vertices
      .map((v) => s.buildings[v]?.seat)
      .filter((seat): seat is number => seat !== undefined && seat !== mover && handSizes[seat] > 0),
  ),
];

/** Blocking your own tile costs a card (and pays two tokens) if you have one to give. */
export const blockerPenaltyDue = (s: PublicState, seat: number, tile: number, cards: number): boolean =>
  cards > 0 && s.board.tiles[tile].vertices.some((v) => s.buildings[v]?.seat === seat);

/** Expected production strength of a corner, used by bots. */
export function vertexValue(s: PublicState, v: number): number {
  const tiles = s.board.vertices[v].tiles.map((t) => s.board.tiles[t]);
  const variety = new Set(tiles.map((t) => TERRAIN_RESOURCE[t.terrain]).filter(Boolean)).size;
  return tiles.reduce((sum, t) => sum + pips(t.number), 0) + variety;
}

/** Longest trail of one player's roads and ships; enemy buildings cut it. */
export function roadLength(s: PublicState, seat: number): number {
  const used = new Set<number>();
  const walk = (v: number, isStart: boolean): number => {
    const building = s.buildings[v];
    if (!isStart && building && building.seat !== seat) return 0;
    let best = 0;
    for (const e of s.board.vertices[v].edges) {
      if (!ownsRoute(s, e, seat) || used.has(e)) continue;
      used.add(e);
      const edge = s.board.edges[e];
      best = Math.max(best, 1 + walk(edge.a === v ? edge.b : edge.a, false));
      used.delete(e);
    }
    return best;
  };
  return s.board.vertices.reduce((max, v) => Math.max(max, walk(v.id, true)), 0);
}
