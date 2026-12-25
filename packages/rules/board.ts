import { ISLE_NUMBERS, ISLE_TERRAIN, MAIN_NUMBERS, MAIN_TERRAIN, TERRAIN_RESOURCE } from './config';
import { shuffle } from './rng';
import { RESOURCES, type Board, type Edge, type Rng, type Terrain, type Tile, type Vertex } from './types';

const RADIUS = 4; // main island (19) inside a ring of sea, three small islands beyond it

/** Which island a hex belongs to: 0 is the main one, null is sea. */
function islandAt(q: number, r: number): number | null {
  const distance = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  if (distance <= 2) return 0;
  if (distance < RADIUS) return null;
  // Position 0..23 around the outer ring; each small island is 4 hexes followed by 4 of sea.
  const angle = Math.atan2(1.5 * r, Math.sqrt(3) * (q + r / 2));
  const slot = Math.round(((angle + Math.PI) / (2 * Math.PI)) * 24 + 2) % 24;
  return slot % 8 < 4 ? 1 + Math.floor(slot / 8) : null;
}

/** Pointy-top hexes of size 1, addressed by axial (q, r). */
function geometry(): Pick<Board, 'tiles' | 'vertices' | 'edges'> {
  const tiles: Tile[] = [];
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];
  const vertexIds = new Map<string, number>();
  const edgeIds = new Map<string, number>();

  for (let r = -RADIUS; r <= RADIUS; r++) {
    for (let q = -RADIUS; q <= RADIUS; q++) {
      if (Math.abs(q + r) > RADIUS) continue;
      const tile: Tile = { id: tiles.length, q, r, x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r, terrain: 'desert', number: null, island: islandAt(q, r), vertices: [], edges: [] };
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

export function generateBoard(rng: Rng): Board {
  const base = geometry();
  const expand = (counts: [Terrain, number][]) => counts.flatMap(([t, n]) => Array<Terrain>(n).fill(t));
  const main = base.tiles.filter((t) => t.island === 0);
  const isles = base.tiles.filter((t) => t.island !== null && t.island > 0);
  base.tiles.forEach((t) => (t.terrain = 'water'));

  const fill = (tiles: Tile[], counts: [Terrain, number][], tokens: number[]) => {
    const terrains = shuffle(expand(counts), rng);
    const numbers = shuffle(tokens, rng);
    let next = 0;
    tiles.forEach((tile, i) => {
      tile.terrain = terrains[i];
      tile.number = terrains[i] === 'desert' ? null : numbers[next++];
    });
  };

  for (let attempt = 0; attempt < 20000; attempt++) {
    fill(main, MAIN_TERRAIN, MAIN_NUMBERS);
    fill(isles, ISLE_TERRAIN, ISLE_NUMBERS);
    if (!isFair(base)) continue;

    // Ten harbours spread evenly around the main island.
    const coast = base.edges
      .filter((e) => e.tiles.filter((t) => base.tiles[t].island === 0).length === 1)
      .map((e) => ({ id: e.id, angle: Math.atan2(base.vertices[e.a].y + base.vertices[e.b].y, base.vertices[e.a].x + base.vertices[e.b].x) }))
      .sort((a, b) => a.angle - b.angle);
    const kinds = shuffle([null, null, null, ...RESOURCES], rng);
    const harbours = kinds.map((resource, i) => ({ edge: coast[Math.floor((i * coast.length) / kinds.length)].id, resource }));
    return { ...base, harbours };
  }
  throw new Error('Could not generate a fair board');
}
