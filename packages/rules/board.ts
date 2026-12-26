import { ISLE_NUMBERS, MAIN_NUMBERS, MAPS, TERRAIN_RESOURCE, type MapSize } from './config';
import { shuffle } from './rng';
import { RESOURCES, type Board, type Edge, type Rng, type Terrain, type Tile, type Vertex } from './types';

type Hex = readonly [q: number, r: number];
const key = (q: number, r: number) => `${q},${r}`;
const STEPS: Hex[] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const distance = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
const angleOf = (q: number, r: number) => Math.atan2(1.5 * r, Math.sqrt(3) * (q + r / 2));

/** The hexes exactly `radius` from the centre, going round once. */
function ring(radius: number): Hex[] {
  const out: Hex[] = [];
  let q = -radius, r = radius;
  for (const [dq, dr] of STEPS) {
    for (let i = 0; i < radius; i++) {
      out.push([q, r]);
      q += dq;
      r += dr;
    }
  }
  return out;
}

/** Which island each land hex belongs to (0 is the main one), and how far the sea reaches. */
function layout(size: MapSize): { radius: number; land: Map<string, number> } {
  const land = new Map<string, number>();
  const disc = (radius: number) => {
    for (let q = -radius; q <= radius; q++) for (let r = -radius; r <= radius; r++) if (distance(q, r) <= radius) land.set(key(q, r), 0);
  };
  const put = (island: number, hexes: Hex[]) => hexes.forEach(([q, r]) => land.set(key(q, r), island));

  if (size === 'small') {
    // Seven hexes plus three more makes a triangle, with a two-hex island off each side.
    disc(1);
    put(0, [[2, -1], [-1, -1], [-1, 2]]);
    put(1, [[2, 1], [1, 2]]);
    put(2, [[-3, 2], [-3, 1]]);
    put(3, [[1, -3], [2, -3]]);
    return { radius: 3, land };
  }
  if (size === 'medium') {
    disc(2);
    // 24 hexes in the outer ring: each small island is 4 of them followed by 4 of sea.
    const outer = ring(4);
    for (const [q, r] of outer) {
      const slot = Math.round(((angleOf(q, r) + Math.PI) / (2 * Math.PI)) * 24 + 2) % 24;
      if (slot % 8 < 4) land.set(key(q, r), 1 + Math.floor(slot / 8));
    }
    return { radius: 4, land };
  }
  // Large maps: six islands, each a short run along one ring with a little more behind it.
  const main = { large: 3, xlarge: 4, jumbo: 5 }[size];
  const along = size === 'large' ? 3 : 4;
  disc(main);
  const near = ring(main + 2);
  const far = ring(main + 3);
  for (let isle = 0; isle < 6; isle++) {
    const start = isle * (main + 2) + Math.floor((main + 2 - along) / 2);
    const front = near.slice(start, start + along);
    const [mq, mr] = [(front[0][0] + front[along - 1][0]) / 2, (front[0][1] + front[along - 1][1]) / 2];
    const off = ([q, r]: Hex) => Math.abs(Math.atan2(Math.sin(angleOf(q, r) - angleOf(mq, mr)), Math.cos(angleOf(q, r) - angleOf(mq, mr))));
    // Large alternates islands of 4 and 5; the bigger maps use 6 throughout.
    const behind = size === 'large' ? 1 + (isle % 2) : 2;
    put(isle + 1, [...front, ...[...far].sort((a, b) => off(a) - off(b)).slice(0, behind)]);
  }
  return { radius: main + 3, land };
}

/** Pointy-top hexes of size 1, addressed by axial (q, r). */
function geometry(size: MapSize): Pick<Board, 'tiles' | 'vertices' | 'edges'> {
  const { radius, land } = layout(size);
  const tiles: Tile[] = [];
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];
  const vertexIds = new Map<string, number>();
  const edgeIds = new Map<string, number>();

  for (let r = -radius; r <= radius; r++) {
    for (let q = -radius; q <= radius; q++) {
      if (Math.abs(q + r) > radius) continue;
      const tile: Tile = { id: tiles.length, q, r, x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r, terrain: 'desert', number: null, island: land.get(key(q, r)) ?? null, vertices: [], edges: [] };
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 180) * (60 * i - 30);
        const x = tile.x + Math.cos(angle);
        const y = tile.y + Math.sin(angle);
        const key = `${Math.round(x * 100)},${Math.round(y * 100)}`;
        let id = vertexIds.get(key);
        if (id === undefined) {
          id = vertices.length;
          vertexIds.set(key, id);
          vertices.push({ id, x, y, tiles: [], edges: [], neighbors: [] });
        }
        tile.vertices.push(id);
        vertices[id].tiles.push(tile.id);
      }
      for (let i = 0; i < 6; i++) {
        const a = tile.vertices[i];
        const b = tile.vertices[(i + 1) % 6];
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        let id = edgeIds.get(key);
        if (id === undefined) {
          id = edges.length;
          edgeIds.set(key, id);
          edges.push({ id, a, b, tiles: [] });
          vertices[a].edges.push(id);
          vertices[b].edges.push(id);
          vertices[a].neighbors.push(b);
          vertices[b].neighbors.push(a);
        }
        tile.edges.push(id);
        edges[id].tiles.push(tile.id);
      }
      tiles.push(tile);
    }
  }
  return { tiles, vertices, edges };
}

export const pips = (n: number | null): number => (n === null ? 0 : 6 - Math.abs(7 - n));

export const isLandTile = (t: Tile): boolean => t.island !== null;

/** Rejects maps with touching 6/8s or a resource that is far too rich or poor per tile. */
export function isFair(board: Pick<Board, 'tiles' | 'edges'>): boolean {
  const hot = (id: number) => pips(board.tiles[id].number) === 5;
  if (board.edges.some((e) => e.tiles.length === 2 && hot(e.tiles[0]) && hot(e.tiles[1]))) return false;
  return RESOURCES.every((res) => {
    const own = board.tiles.filter((t) => t.island === 0 && TERRAIN_RESOURCE[t.terrain] === res);
    const average = own.reduce((sum, t) => sum + pips(t.number), 0) / own.length;
    return average >= 2 && average <= 4.4;
  });
}

/** `count` number tokens in the same proportions as `set`. */
function numberTokens(set: number[], count: number): number[] {
  const whole = Math.floor(count / set.length), rest = count - whole * set.length;
  return [...Array<number[]>(whole).fill(set).flat(), ...Array.from({ length: rest }, (_, i) => set[Math.floor(((i + 0.5) * set.length) / rest)])];
}

/**
 * Big maps have so many 6s and 8s that a plain shuffle almost always leaves two touching.
 * This swaps each offending one with a token that is safe where it lands.
 */
function separateHot(tiles: Tile[], neighbours: number[][], all: Tile[], rng: Rng) {
  const hot = (t: Tile) => pips(t.number) === 5;
  const crowded = (t: Tile, ignore?: Tile) => neighbours[t.id].some((id) => all[id] !== ignore && hot(all[id]));
  for (const tile of shuffle(tiles, rng)) {
    if (!hot(tile) || !crowded(tile)) continue;
    const spots = tiles.filter((t) => t.number !== null && !hot(t) && !crowded(t, tile));
    if (!spots.length) return; // isFair rejects the map and it is dealt again
    const spot = spots[rng(spots.length)];
    [tile.number, spot.number] = [spot.number, tile.number];
  }
}

export function generateBoard(rng: Rng, size: MapSize = 'medium'): Board {
  const spec = MAPS[size];
  const base = geometry(size);
  const expand = (counts: [Terrain, number][]) => counts.flatMap(([t, n]) => Array<Terrain>(n).fill(t));
  const main = base.tiles.filter((t) => t.island === 0);
  const isles = base.tiles.filter((t) => t.island !== null && t.island > 0);
  const neighbours = base.tiles.map((t) => t.edges.flatMap((e) => base.edges[e].tiles.filter((id) => id !== t.id)));
  base.tiles.forEach((t) => (t.terrain = 'water'));

  const fill = (tiles: Tile[], counts: [Terrain, number][], set: number[]) => {
    const terrains = shuffle(expand(counts), rng);
    const numbers = shuffle(numberTokens(set, terrains.filter((t) => t !== 'desert').length), rng);
    let next = 0;
    tiles.forEach((tile, i) => {
      tile.terrain = terrains[i];
      tile.number = terrains[i] === 'desert' ? null : numbers[next++];
    });
  };

  for (let attempt = 0; attempt < 20000; attempt++) {
    fill(main, spec.main, MAIN_NUMBERS);
    fill(isles, spec.isles, ISLE_NUMBERS);
    if (size !== 'small' && size !== 'medium') {
      separateHot(main, neighbours, base.tiles, rng);
      separateHot(isles, neighbours, base.tiles, rng);
    }
    if (!isFair(base)) continue;

    // Harbours spread evenly around the main island.
    // The small map's coast has notches, where a harbour sign would be hidden under a neighbouring tile.
    const clear = (e: Edge) => {
      const x = (base.vertices[e.a].x + base.vertices[e.b].x) / 2, y = (base.vertices[e.a].y + base.vertices[e.b].y) / 2;
      const out = 1 + 0.55 / Math.hypot(x, y); // where the sign is drawn
      return main.every((t) => Math.hypot(x * out - t.x, y * out - t.y) > 1.2);
    };
    const coast = base.edges
      .filter((e) => e.tiles.filter((t) => base.tiles[t].island === 0).length === 1 && (size !== 'small' || clear(e)))
      .map((e) => ({ id: e.id, angle: Math.atan2(base.vertices[e.a].y + base.vertices[e.b].y, base.vertices[e.a].x + base.vertices[e.b].x) }))
      .sort((a, b) => a.angle - b.angle);
    const { each, any } = spec.harbours;
    const kinds = shuffle([...Array<null>(any).fill(null), ...Array.from({ length: each }, () => RESOURCES).flat()], rng);
    const harbours = kinds.map((resource, i) => ({ edge: coast[Math.floor((i * coast.length) / kinds.length)].id, resource }));
    return { ...base, harbours };
  }
  throw new Error('Could not generate a fair board');
}
