// Off-chain table talk over public Nostr relays: free, instant, no wallet prompt.
// Game state stays onchain; only the conversation lives here.
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { useCallback, useEffect, useState } from "react";
import { GAME } from "../config";

export const TALK_RELAYS = ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"];
export const TALK_KIND = 4242; // regular (stored) app-specific kind, so late joiners see history
const HISTORY_SECONDS = 12 * 60 * 60;

export type TalkMessage = { id: string; at: number; seat: number; address: string; text: string };

let pool: SimplePool | null = null;
export const getPool = () => (pool ??= new SimplePool());

export const talkTopic = (gameId: bigint) => `ciphervale:${GAME.toLowerCase()}:${gameId}`;

const bytesToHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

/** Per-browser Nostr key. It only signs chat events; it is not the player's wallet. */
export function talkKey(): Uint8Array {
  try {
    const saved = localStorage.getItem("cv:talk-key");
    if (saved) return hexToBytes(saved);
    const sk = generateSecretKey();
    localStorage.setItem("cv:talk-key", bytesToHex(sk));
    return sk;
  } catch {
    return generateSecretKey();
  }
}

function parse(ev: { id: string; created_at: number; content: string }, gameId: bigint): TalkMessage | null {
  try {
    const c = JSON.parse(ev.content) as { g?: string; s?: number; a?: string; m?: string };
    if (c.g !== gameId.toString() || typeof c.s !== "number" || typeof c.m !== "string") return null;
    return { id: ev.id, at: ev.created_at, seat: c.s, address: c.a ?? "", text: c.m.slice(0, 280) };
  } catch {
    return null;
  }
}

export function useTableTalk(gameId: bigint) {
  const [state, setState] = useState<{ gameId: bigint; list: TalkMessage[] }>({ gameId, list: [] });
  const messages = state.gameId === gameId ? state.list : [];
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const seen = new Set<string>();
    const sub = getPool().subscribeMany(
      TALK_RELAYS,
      { kinds: [TALK_KIND], "#t": [talkTopic(gameId)], since: Math.floor(Date.now() / 1000) - HISTORY_SECONDS },
      {
        onevent: (ev) => {
          if (seen.has(ev.id)) return;
          seen.add(ev.id);
          const m = parse(ev, gameId);
          // De-duplicate in state too: a closing subscription (e.g. React StrictMode remount) can still deliver.
          if (!m) return;
          setState((prev) => {
            const list = prev.gameId === gameId ? prev.list : [];
            return list.some((x) => x.id === m.id) ? prev : { gameId, list: [...list, m].sort((a, b) => a.at - b.at) };
          });
        },
        oneose: () => setConnected(true),
      },
    );
    return () => sub.close();
  }, [gameId]);

  const send = useCallback(
    async (seat: number, address: string, text: string) => {
      const ev = finalizeEvent(
        {
          kind: TALK_KIND,
          created_at: Math.floor(Date.now() / 1000),
          tags: [["t", talkTopic(gameId)]],
          content: JSON.stringify({ g: gameId.toString(), s: seat, a: address, m: text.slice(0, 280) }),
        },
        talkKey(),
      );
      // Succeed if at least one relay accepted it.
      await Promise.any(getPool().publish(TALK_RELAYS, ev));
    },
    [gameId],
  );

  return { messages, send, connected };
}
