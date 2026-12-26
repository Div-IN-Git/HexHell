/** `npm run host`: makes this computer the game server and prints a public link. */
import { execSync, spawn } from 'node:child_process';
import { createProxy } from './proxy';

const PAGE_PORT = Number(process.env.HOST_PORT ?? 8080);
const GAME_PORT = Number(process.env.PORT ?? 2567);

console.log('Building the game…');
execSync('npx vite build', { stdio: 'inherit', env: { ...process.env, VITE_SAME_ORIGIN: '1' } });

process.env.PORT = String(GAME_PORT);
await import('../../apps/server/main');
await new Promise<void>((done) => createProxy('dist', GAME_PORT).listen(PAGE_PORT, done));
console.log(`On this computer: http://localhost:${PAGE_PORT}`);

console.log('Asking Cloudflare for a public link…');
const tunnel = spawn('cloudflared', ['tunnel', '--url', `http://localhost:${PAGE_PORT}`]);
let shown = false;
let output = '';
const watch = (chunk: Buffer) => {
  if (shown) return;
  output += chunk;
  const link = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  if (!link || link.includes('//api.')) return;
  shown = true;
  console.log(`\n  PLAY ONLINE: ${link}\n\nOpen that link yourself too, create a room, and share the invite link it shows.\nKeep this window open. Press Ctrl+C to stop.\n`);
};
tunnel.stdout.on('data', watch);
tunnel.stderr.on('data', watch);
tunnel.on('error', () => console.error('cloudflared is not installed. See "Play over the internet" in README.md.'));
tunnel.on('exit', (code) => {
  if (!shown && code !== null) console.error(`No public link. cloudflared said:\n${output.slice(-1500)}`);
});
process.on('exit', () => tunnel.kill());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit());
