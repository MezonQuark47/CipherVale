// Off-chain table talk for bots, same protocol as the web app (frontend/src/lib/talk.ts).
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { SimplePool, useWebSocketImplementation } from "nostr-tools/pool";
import WebSocket from "ws";
import { GAME } from "./config.js";

// Node's built-in WebSocket recurses forever when a relay refuses the connection; use `ws` instead.
useWebSocketImplementation(WebSocket);

export const TALK_RELAYS = ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"];
export const TALK_KIND = 4242;

const pool = new SimplePool();
const topic = (gameId: bigint) => `ciphervale:${GAME.toLowerCase()}:${gameId}`;

export type Talk = { seat: number; text: string };

/** Listen to the table; calls `onTalk` once per message. */
export function listen(gameId: bigint, onTalk: (t: Talk) => void) {
  const seen = new Set<string>();
  return pool.subscribeMany(
    TALK_RELAYS,
    { kinds: [TALK_KIND], "#t": [topic(gameId)], since: Math.floor(Date.now() / 1000) - 12 * 60 * 60 },
    {
      onevent: (ev) => {
        if (seen.has(ev.id)) return;
        seen.add(ev.id);
        try {
          const c = JSON.parse(ev.content) as { g?: string; s?: number; m?: string };
          if (c.g === gameId.toString() && typeof c.s === "number" && typeof c.m === "string") onTalk({ seat: c.s, text: c.m });
        } catch {
          /* ignore malformed */
        }
      },
    },
  );
}

/** A speaker per bot, each with its own chat key. */
export function speaker(gameId: bigint, address: string) {
  const sk = generateSecretKey();
  return async (seat: number, text: string) => {
    const ev = finalizeEvent(
      {
        kind: TALK_KIND,
        created_at: Math.floor(Date.now() / 1000),
        tags: [["t", topic(gameId)]],
        content: JSON.stringify({ g: gameId.toString(), s: seat, a: address, m: text.slice(0, 280) }),
      },
      sk,
    );
    await Promise.any(pool.publish(TALK_RELAYS, ev));
  };
}
