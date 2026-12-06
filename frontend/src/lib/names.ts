// Player nicknames, published off-chain on the same Nostr relays as table talk.
// A name is a display label only; game identity is always the wallet address.
import { finalizeEvent } from "nostr-tools/pure";
import { useCallback, useEffect, useState } from "react";
import { chainNow } from "./clock";
import { getPool, talkKey, TALK_RELAYS } from "./talk";

const NAME_KIND = 4243;
const NAME_TAG = "ciphervale-name";
const MAX_NAME = 18;

export const cleanName = (raw: string) => raw.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, MAX_NAME);

/** Latest nickname per address (lowercase) for the given players. */
export function useNames(addresses: string[]) {
  const key = addresses.map((a) => a.toLowerCase()).sort().join(",");
  const [names, setNames] = useState<Record<string, { name: string; at: number }>>({});

  useEffect(() => {
    if (!key) return;
    const wanted = key.split(",");
    const sub = getPool().subscribeMany(
      TALK_RELAYS,
      { kinds: [NAME_KIND], "#t": [NAME_TAG], "#a": wanted },
      {
        onevent: (ev) => {
          const addr = ev.tags.find((t) => t[0] === "a")?.[1];
          const name = cleanName(ev.content);
          if (!addr || !name || !wanted.includes(addr)) return;
          setNames((prev) => (prev[addr] && prev[addr].at >= ev.created_at ? prev : { ...prev, [addr]: { name, at: ev.created_at } }));
        },
      },
    );
    return () => sub.close();
  }, [key]);

  const nameOf = useCallback((address?: string) => (address ? names[address.toLowerCase()]?.name : undefined), [names]);
  return nameOf;
}

export async function publishName(address: string, raw: string) {
  const name = cleanName(raw);
  if (!name) throw new Error("Pick a name with letters or numbers.");
  const ev = finalizeEvent(
    {
      kind: NAME_KIND,
      created_at: chainNow(),
      tags: [
        ["t", NAME_TAG],
        ["a", address.toLowerCase()],
      ],
      content: name,
    },
    talkKey(),
  );
  await Promise.any(getPool().publish(TALK_RELAYS, ev));
  try {
    localStorage.setItem(`cv:name:${address.toLowerCase()}`, name);
  } catch {
    /* storage unavailable */
  }
  return name;
}

export function savedName(address?: string): string {
  if (!address) return "";
  try {
    return localStorage.getItem(`cv:name:${address.toLowerCase()}`) ?? "";
  } catch {
    return "";
  }
}
