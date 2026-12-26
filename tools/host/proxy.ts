/** One port for everything: serves the built page and passes the rest to the game server. */
import { createReadStream, statSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { connect } from 'node:net';
import { extname, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml',
};

/** The built file a URL asks for, or null. Never anything outside the build folder. */
function fileFor(root: string, url: string): string | null {
  try {
    const path = decodeURIComponent(url.split('?')[0]);
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    return file.startsWith(root + sep) && statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

export function createProxy(folder: string, gamePort: number): Server {
  const root = resolve(folder);
  const forward = (req: IncomingMessage, res: ServerResponse) => {
    const out = request({ host: 'localhost', port: gamePort, path: req.url, method: req.method, headers: req.headers }, (back) => {
      res.writeHead(back.statusCode ?? 502, back.headers);
      back.pipe(res);
    });
    out.on('error', () => res.writeHead(502).end('Game server unavailable'));
    req.pipe(out);
  };
  const server = createServer((req, res) => {
    const file = req.method === 'GET' ? fileFor(root, req.url ?? '/') : null;
    if (!file) return forward(req, res);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  // WebSockets: replay the upgrade request to the game server, then join the two sockets.
  server.on('upgrade', (req, socket, head) => {
    const game = connect(gamePort, 'localhost', () => {
      const headers = [];
      for (let i = 0; i < req.rawHeaders.length; i += 2) headers.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      game.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
      game.write(head);
      socket.pipe(game).pipe(socket);
    });
    game.on('error', () => socket.destroy());
    socket.on('error', () => game.destroy());
    // Close both sides together, so the game server learns at once that a player has gone.
    socket.on('close', () => game.destroy());
    game.on('close', () => socket.destroy());
  });
  return server;
}
