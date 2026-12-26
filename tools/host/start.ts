/** `npm start`: runs the built game on a hosting service, on the one port it provides. */
import { createProxy } from './proxy';

const port = Number(process.env.PORT ?? 8080);
const gamePort = port === 2567 ? 2568 : 2567;
process.env.PORT = String(gamePort); // the game server stays private behind the proxy
await import('../../apps/server/main');
createProxy('dist', gamePort).listen(port, () => console.log(`Archipelago is live on :${port}`));
