import Phaser from 'phaser';
import { TERRAIN_RESOURCE } from '../../packages/rules';
import { ART } from './assets';
import { setupEdges, setupVertices, roadSpots, shipSpots, settlementSpots, citySpots, capitalSpots, airfieldSpots, targetSpots, repairSpots, brokenSpots, isBroken, isCrossing, pips, RESOURCE_NAME, PLAYER_COLOURS, colourOf, type PlayerView, type Terrain } from '../../packages/rules';

/** Colours that have their own boat picture. The rest are repainted from the red boat. */
const BOAT_ART: Record<number, keyof typeof ART> = { 0: 'boat0', 1: 'boat1', 3: 'boat2', 6: 'boat3' };
const paint = (seat: number, view: PlayerView) => PLAYER_COLOURS[colourOf(view.players, seat)][1];
const LAND: Record<Terrain, number> = { forest: 0x2f7d4a, hills: 0xc4673d, mountains: 0x8c93a1, fields: 0xe8bd45, pasture: 0x93c95a, copperfield: 0x4aa39b, coalfield: 0x716a7a, desert: 0xdccb95, water: 0x2680a0 };
const S = 72;
/** The medium map's canvas; bigger maps get a bigger one at the same tile size. */
const BASE_W = 1180, BASE_H = 1040;

export type BuildMode = 'road' | 'ship' | 'settlement' | 'upgrade' | 'capital' | 'launch' | 'repair' | 'builder' | null;
export interface Picks { vertex(id: number): void; edge(id: number): void; tile(id: number): void }

export class BoardScene extends Phaser.Scene {
  private view: PlayerView | null = null;
  private mode: BuildMode = null;
  private w = BASE_W;
  private h = BASE_H;
  constructor(private picks: Picks) {
    super('board');
  }

  create() {
    // Decode the pictures ourselves: a published page may not fetch data: URLs.
    void Promise.all(Object.entries(ART).map(async ([key, src]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      this.textures.addImage(key, img);
    })).then(() => {
      this.paintBoats();
      this.draw();
    });
    this.draw();
  }

  /** Repaints the red parts of the red boat for colours without a picture of their own. */
  private paintBoats() {
    const source = this.textures.get('boat0').getSourceImage() as HTMLImageElement;
    PLAYER_COLOURS.forEach(([, hex], colour) => {
      if (BOAT_ART[colour]) return;
      const canvas = document.createElement('canvas');
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(source, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
        if (r < 70 || r - Math.max(g, b) < 50) continue; // outline, white, windows
        const shade = r / 220, lift = Math.min(g, b) / 255; // keep shadows and highlights
        [hex >> 16, (hex >> 8) & 255, hex & 255].forEach((c, k) => (px[i + k] = Math.min(255, c * shade + (255 - c) * lift)));
      }
      ctx.putImageData(data, 0, 0);
      this.textures.addCanvas(`boat-${colour}`, canvas);
    });
  }

  /** Adds a picture fitted inside a box, keeping its shape. */
  private picture(key: string, x: number, y: number, width: number, height: number) {
    if (!this.textures.exists(key)) return;
    const img = this.add.image(x, y, key);
    img.setScale(Math.min(width / img.width, height / img.height));
    return img;
  }

  show(view: PlayerView | null, mode: BuildMode) {
    this.view = view;
    this.mode = mode;
    if (view) this.fit(view);
    if (this.sys.isActive()) this.draw();
  }

  /** How many times wider or taller this map is than the medium one. */
  sizeFactor() {
    return Math.max(1, this.w / BASE_W, this.h / BASE_H);
  }

  /** Sizes the canvas to the land, keeping the medium map's proportions and sea margin. */
  private fit(view: PlayerView) {
    const land = view.board.tiles.filter((t) => t.island !== null);
    const reachX = Math.max(...land.map((t) => Math.abs(t.x))) + Math.sqrt(3) / 2;
    const reachY = Math.max(...land.map((t) => Math.abs(t.y))) + 1;
    const factor = Math.max((2 * reachX * S + 60) / BASE_W, (2 * reachY * S + 60) / BASE_H);
    // Small maps keep less margin, so their tiles come out larger on screen.
    const scale = Math.abs(factor - 1) < 0.08 ? 1 : factor;
    const w = Math.round(BASE_W * scale), h = Math.round(BASE_H * scale);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.scale?.setGameSize(w, h);
  }

  /** A small mushroom cloud over a building, drawn in the page so board redraws don't cut it off. */
  blast(vertex: number) {
    const canvas = this.game?.canvas;
    if (!canvas || !this.view) return;
    const p = this.at(this.view.board.vertices[vertex]);
    const node = document.createElement('div');
    node.className = 'blast';
    node.style.left = `${canvas.offsetLeft + (p.x / this.w) * canvas.clientWidth}px`;
    node.style.top = `${canvas.offsetTop + (p.y / this.h) * canvas.clientHeight}px`;
    node.innerHTML = '<i class="ring"></i><i class="stem"></i><i class="cap"></i><i class="flash"></i>';
    canvas.parentElement!.append(node);
    setTimeout(() => node.remove(), 1600);
  }

  private at(p: { x: number; y: number }) {
    return new Phaser.Math.Vector2(this.w / 2 + p.x * S, this.h / 2 + p.y * S);
  }

  private draw() {
    this.children.removeAll(true);
    const view = this.view;
    if (!view) return;
    const { board } = view;
    const g = this.add.graphics();
    const myTurn = view.turn === view.you;

    for (const tile of board.tiles) {
      const pts = tile.vertices.map((v) => this.at(board.vertices[v]));
      const c = this.at(tile);
      if (tile.terrain === 'water') {
        g.lineStyle(1.5, 0xffffff, 0.35).strokePoints(pts, true, true);
        continue;
      }
      // beach, then a darker side face for depth, then the land
      g.lineStyle(16, 0xf1dfae).strokePoints(pts, true, true);
      g.fillStyle(0x000000, 0.22).fillPoints(pts.map((p) => new Phaser.Math.Vector2(p.x, p.y + 7)), true);
      g.fillStyle(LAND[tile.terrain]).fillPoints(pts, true);
      g.lineStyle(3, 0xfdf6e0, 0.85).strokePoints(pts, true, true);
      const yields = TERRAIN_RESOURCE[tile.terrain];
      if (!yields) this.scenery(g, tile.terrain, c.x, c.y);
    }

    // Pictures go on after all land is painted, so no neighbouring tile covers them.
    for (const tile of board.tiles) {
      const yields = TERRAIN_RESOURCE[tile.terrain];
      if (yields) { const c = this.at(tile); this.picture(yields, c.x, c.y - 30, 52, 44); }
    }

    for (const tile of board.tiles) {
      const c = this.at(tile);
      if (tile.number !== null) {
        const hot = pips(tile.number) === 5;
        g.fillStyle(0xfdf6e0).fillCircle(c.x, c.y + 12, 22);
        this.label(c.x, c.y + 8, String(tile.number), 20, hot ? '#b3261e' : '#22303c');
        this.label(c.x, c.y + 24, '•'.repeat(pips(tile.number)), 10, hot ? '#b3261e' : '#22303c');
      }
      if (tile.id === view.blocker) {
        g.fillStyle(0x1d2430).fillEllipse(c.x + 32, c.y + 14, 22, 10).fillTriangle(c.x + 22, c.y + 14, c.x + 42, c.y + 14, c.x + 32, c.y - 20).fillCircle(c.x + 32, c.y - 20, 8);
      }
    }

    for (const harbour of board.harbours) {
      const edge = board.edges[harbour.edge];
      const a = this.at(board.vertices[edge.a]), b = this.at(board.vertices[edge.b]);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const len = Math.hypot(mx - this.w / 2, my - this.h / 2);
      const x = mx + ((mx - this.w / 2) / len) * 40, y = my + ((my - this.h / 2) / len) * 40;
      g.lineStyle(4, 0x8a5a32).lineBetween(x, y, a.x, a.y).lineBetween(x, y, b.x, b.y);
      g.fillStyle(0x8a5a32).fillRoundedRect(x - 30, y - 16, 60, 32, 8);
      this.label(x, y, harbour.resource ? `${RESOURCE_NAME[harbour.resource]}\n2:1` : 'Any\n3:1', 11, '#fff6e0');
    }

    // Dashed lanes mark the only places a ship can go.
    for (const edge of board.edges) {
      if (!isCrossing(view, edge.id) || view.ships[edge.id] !== undefined) continue;
      const a = this.at(board.vertices[edge.a]), b = this.at(board.vertices[edge.b]);
      for (const from of [0.08, 0.4, 0.72]) {
        g.lineStyle(5, 0xffffff, 0.85).lineBetween(a.x + (b.x - a.x) * from, a.y + (b.y - a.y) * from, a.x + (b.x - a.x) * (from + 0.2), a.y + (b.y - a.y) * (from + 0.2));
      }
    }

    // Roads run corner to corner. All of a player's outlines go down before any fill,
    // with a round joint at each end, so neighbouring pieces read as one road.
    for (let seat = 0; seat < view.players.length; seat++) {
      const ends = Object.entries(view.roads).filter(([, owner]) => owner === seat).map(([id]) => {
        const edge = board.edges[Number(id)];
        return [this.at(board.vertices[edge.a]), this.at(board.vertices[edge.b])] as const;
      });
      for (const [width, colour] of [[14, 0x1d2430], [8, paint(seat, view)]] as const) {
        for (const [a, b] of ends) {
          g.lineStyle(width, colour).lineBetween(a.x, a.y, b.x, b.y);
          g.fillStyle(colour).fillCircle(a.x, a.y, width / 2).fillCircle(b.x, b.y, width / 2);
        }
      }
    }

    // A ship is its own road at sea, so only the boat is drawn.
    for (const [id, seat] of Object.entries(view.ships)) {
      const edge = board.edges[Number(id)];
      const a = this.at(board.vertices[edge.a]), b = this.at(board.vertices[edge.b]);
      const colour = colourOf(view.players, seat);
      this.picture(BOAT_ART[colour] ?? `boat-${colour}`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 4, 58, 46);
    }

    for (const [id, b] of Object.entries(view.buildings)) {
      const { x, y } = this.at(board.vertices[Number(id)]);
      const colour = paint(b.seat, view);
      // The picture is white, so tinting gives it the player's colour; the dark outline stays dark.
      this.picture(b.kind, x, y - 4, b.kind === 'settlement' ? 42 : 52, 46)?.setTint(colour);
      // One red cross for damaged, a dark ring as well for broken.
      if (b.hits) {
        const g = this.add.graphics(); // above the picture
        g.lineStyle(9, 0xffffff).lineBetween(x - 12, y - 12, x + 12, y + 12).lineBetween(x + 12, y - 12, x - 12, y + 12);
        g.lineStyle(5, 0xd62828).lineBetween(x - 12, y - 12, x + 12, y + 12).lineBetween(x + 12, y - 12, x - 12, y + 12);
        if (isBroken(b)) g.lineStyle(3, 0x1d2430).strokeCircle(x, y, 20);
      }
    }

    // Legal targets for whatever the player is doing right now.
    if (!myTurn) return;
    if (view.phase === 'setup') {
      if (view.setupVertex === null) this.vertexTargets(setupVertices(view));
      else this.edgeTargets(setupEdges(view));
    } else if (view.phase === 'blocker') {
      for (const tile of board.tiles) if (tile.island !== null && tile.id !== view.blocker) this.target(this.at(tile).x, this.at(tile).y - 26, 14, () => this.picks.tile(tile.id));
    } else if (view.freeRoads) {
      this.edgeTargets(roadSpots(view, view.you));
    } else if (this.mode === 'builder') {
      this.vertexTargets(brokenSpots(view, view.you)); // also before rolling
    } else if (view.phase === 'main') {
      if (this.mode === 'road') this.edgeTargets(roadSpots(view, view.you));
      if (this.mode === 'ship') this.edgeTargets(shipSpots(view, view.you));
      if (this.mode === 'capital') this.vertexTargets(capitalSpots(view, view.you));
      if (this.mode === 'settlement') this.vertexTargets(settlementSpots(view, view.you));
      if (this.mode === 'upgrade') this.vertexTargets([...new Set([...citySpots(view, view.you), ...airfieldSpots(view, view.you)])]);
      if (this.mode === 'launch') this.vertexTargets(targetSpots(view, view.you));
      if (this.mode === 'repair') this.vertexTargets(repairSpots(view, view.you));
    }
  }

  private vertexTargets(ids: number[]) {
    for (const id of ids) {
      const p = this.at(this.view!.board.vertices[id]);
      this.target(p.x, p.y, 13, () => this.picks.vertex(id));
    }
  }

  private edgeTargets(ids: number[]) {
    for (const id of ids) {
      const e = this.view!.board.edges[id];
      const a = this.at(this.view!.board.vertices[e.a]), b = this.at(this.view!.board.vertices[e.b]);
      this.target((a.x + b.x) / 2, (a.y + b.y) / 2, 11, () => this.picks.edge(id));
    }
  }

  private target(x: number, y: number, r: number, pick: () => void) {
    const dot = this.add.circle(x, y, r, 0xffffff, 0.75).setStrokeStyle(3, 0x1d2430).setInteractive({ useHandCursor: true });
    dot.on('pointerover', () => dot.setScale(1.25)).on('pointerout', () => dot.setScale(1)).on('pointerdown', pick);
  }


  /** Small original illustrations in the upper half of each tile. */
  private scenery(g: Phaser.GameObjects.Graphics, terrain: Terrain, x: number, y: number) {
    for (const [dx, dy] of [[-30, -22], [0, -40], [30, -22]]) {
      const px = x + dx, py = y + dy;
      if (terrain === 'forest') g.fillStyle(0x6b4526).fillRect(px - 2, py + 6, 4, 9).fillStyle(0x14502c).fillTriangle(px - 13, py + 8, px + 13, py + 8, px, py - 18);
      if (terrain === 'mountains') g.fillStyle(0x596072).fillTriangle(px - 19, py + 14, px + 19, py + 14, px, py - 16).fillStyle(0xffffff).fillTriangle(px - 7, py - 5, px + 7, py - 5, px, py - 16);
      if (terrain === 'hills') g.fillStyle(0x9d4727).fillRect(px - 13, py, 12, 7).fillRect(px + 1, py, 12, 7).fillRect(px - 6, py - 9, 12, 7);
      if (terrain === 'fields') for (const s of [-8, 0, 8]) g.lineStyle(3, 0x9a7414).lineBetween(px + s, py + 12, px + s, py - 8).fillStyle(0xfff0a8).fillEllipse(px + s, py - 9, 5, 11);
      if (terrain === 'pasture') g.fillStyle(0x2b2b2b).fillRect(px - 7, py + 5, 3, 8).fillRect(px + 5, py + 5, 3, 8).fillStyle(0xffffff).fillEllipse(px, py, 24, 15).fillStyle(0x2b2b2b).fillCircle(px + 12, py - 3, 5);
      if (terrain === 'copperfield') g.fillStyle(0xc8733a).fillCircle(px - 6, py + 4, 8).fillCircle(px + 7, py + 6, 6).fillCircle(px + 2, py - 6, 7).fillStyle(0xf3b27e).fillCircle(px - 8, py + 2, 2.5).fillCircle(px, py - 8, 2.5);
      if (terrain === 'coalfield') g.fillStyle(0x24222a).fillTriangle(px - 17, py + 11, px - 8, py - 6, px + 2, py + 11).fillTriangle(px - 4, py + 11, px + 6, py - 12, px + 17, py + 11).fillStyle(0x9b95a6).fillTriangle(px + 2, py - 2, px + 6, py - 10, px + 10, py - 1);
      if (terrain === 'desert') g.lineStyle(3, 0xb29a5c).lineBetween(px - 14, py + 6, px, py - 2).lineBetween(px, py - 2, px + 14, py + 6);
    }
  }

  private label(x: number, y: number, text: string, size: number, color: string) {
    this.add.text(x, y, text, { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color, align: 'center' }).setOrigin(0.5);
  }
}

export function createBoard(parent: HTMLElement, picks: Picks): BoardScene {
  const scene = new BoardScene(picks);
  new Phaser.Game({
    type: Phaser.AUTO, parent, width: BASE_W, height: BASE_H, transparent: true, banner: false,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene,
    input: { touch: { capture: false } }, // lets a finger drag scroll a zoomed-in map
  });
  return scene;
}
