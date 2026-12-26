# HexHell (MVP)

A turn-based island strategy game for 2–4 players. Sail to the small islands. First to 12 points on their own turn wins.

## Run it
Needs Node 22 or newer.

```bash
npm install
npm run server   # game server on :2567
npm run dev      # second terminal; open the address it prints (usually http://localhost:5173)
```

Online play: create a room, then share the link. On a local network, start the page with `npm run dev -- --host`.
Playing on this device (bots or pass-and-play) needs no server.

## Play over the internet
One computer is the host. Friends can be on any Wi-Fi or mobile data, and no router setup is needed.

1. Install Cloudflare's tunnel tool once: `winget install --id Cloudflare.cloudflared` (Windows), `brew install cloudflared` (macOS), or see Cloudflare's downloads page (Linux).
2. Run `npm install`, then `npm run host`.
3. Open the `PLAY ONLINE` link it prints, create a room and share the invite link.

The host must stay on and awake with that window open. The link changes on every run. Cloudflare offers these free links for testing, with no uptime guarantee. Anyone who has the link can create rooms.

## Put it on a website (Render)
Upload this folder to a GitHub repository, then create a **Web Service** on render.com from it with:
- Build command: `npm install --include=dev && npm run build:host`
- Start command: `npm start`

## Other commands
| Command | What it does |
| --- | --- |
| `npm test` | Rules, full bot games and a server test (join, validation, rejoin, restore) |
| `npm run typecheck` | Type check |
| `npm run sim -- 1000 4` then `python3 tools/sim/analyse.py` | Turn-order balance report |
| `npm run single` | One offline HTML file in `dist-single/` |
| `npm run build` | Web build in `dist/`; set `VITE_SERVER=wss://your-server` for hosting |

## Sounds
All audio is in `apps/client/assets/sounds/`. To change one, replace the file with a new `.mp3` of the same name. Restart `npm run dev` or rebuild if the old one still plays.

## Layout
- `packages/rules` — pure rules engine, the only place rules live
- `apps/server` — authoritative Colyseus room and match storage
- `apps/client` — Phaser board and HTML panels
- `tools/sim` — bot games and Python analysis

## Map sizes
Pick one on the home screen. Online, the room creator's choice applies.

| Size | Land tiles (main + small islands) | Harbours |
| --- | --- | --- |
| Small | 16 (10 + three of 2) | 7 |
| Medium (default) | 31 (19 + three of 4) | 10 |
| Large | 64 (37 + three of 4 and three of 5) | 13 |
| Extra large | 97 (61 + six of 6) | 18 |
| Jumbo | 127 (91 + six of 6) | 22 |

Costs, piece limits, the bank and the winning score are the same on every size. On the bigger maps, use + to zoom and scroll to move around.

## Rules in this version
| Build | Cost | Points |
| --- | --- | --- |
| Road (land) | wood, clay | |
| Ship (crossing) | wood, wool | |
| Settlement | wood, clay, wheat, wool | 1 |
| City | 2 wheat, 2 iron, 1 coal, 1 copper | 2 |
| Capital (upgrade one city) | 2 copper, 2 coal, 2 wheat | 3 |

- The game opens with each player rolling two dice. Highest total goes first, next highest second, and so on. Tied players roll again, only among themselves. Setup runs in that order and back again.
- Everyone starts on the main island. The first settlement on each small island is worth 1 extra point.
- One ship links two landmasses. It goes only on a dashed crossing: from the main island to each small one.
- Roads and ships form one network, so you can go from road to ship to road without a building in between.
- A 7 makes anyone holding more than 9 cards discard half, then the roller moves the blocker and takes a card.
- The Builder development card (🔨, 2 in the deck) rebuilds one of your broken structures for free.
- **Dev token** (home menu, off by default): dev cards cost 3 tokens instead of resources. You get 1 when the blocker lands on a tile with your building. Block your own tile to get 2 and discard 1 card. Applies to 7s and Guards.
- A missile can damage a player's last working building, but cannot break it.
- Longest road (5 or more, ships included) is worth 2 points.
- Bank trades are 4:1, or 3:1 / 2:1 with a harbour. Player offers can be any amounts of any resources.
- Online turns have 90 seconds. A player away for 2 minutes is played by a bot until they return.

## Status
**Done:** player colour choice (12), the rules above, random fair maps in five sizes with a main island and small islands, ships, copper and coal, bots, pass-and-play, private rooms, hidden hands, rejoin, saving matches to disk.

**Not built yet:** military, ship movement and naval combat, undiscovered islands, industry and advanced resources, events and cards, preset map, accounts, matchmaking, PostgreSQL.

**Before a public launch:** HTTPS/WSS hosting, limits on room creation, origin checks, cleanup of old match files, a load test and legal review.
Rejoining relies on a token kept in the browser tab, so closing the tab gives up the seat to a bot.
