import { defineRoom, defineServer } from 'colyseus';
import { MatchRoom } from './room';

export const server = defineServer({ rooms: { match: defineRoom(MatchRoom).filterBy(['code']) } });
const port = Number(process.env.PORT ?? 2567);
await server.listen(port);
console.log(`Archipelago server on :${port}`);
