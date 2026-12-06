// Sepolia's clock, as the contract sees it.
//
// Phase deadlines are block timestamps. A computer whose clock is off shows the wrong time left, and
// the bots it hosts act at the wrong moment: a player whose PC ran 7.5 minutes slow saw 9:00 on a 90 s
// night, and since their browser bots waited for that local deadline, the night was never closed.
// So every "now" in the app comes from here instead of Date.now().
import { useSyncExternalStore } from "react";
import { createPublicClient } from "viem";
import { sepolia } from "viem/chains";
import { rpcTransport } from "../config";

const client = createPublicClient({ chain: sepolia, transport: rpcTransport() });

// A sample is a block's timestamp minus our clock when that block reached us. Blocks are always a few
// seconds old on arrival, so a sample can only fall short of the true offset: the largest recent one
// is the best estimate.
const WINDOW = 12;
// One slot. Offsets this small cannot be told apart from block age, so a clock within it is trusted.
const SLOT = 12;
// Typical age of the freshest block seen.
const ARRIVAL = 2;

const samples: number[] = [];
let offset = 0;
const listeners = new Set<() => void>();

function settle() {
  const raw = Math.max(...samples);
  const next = Math.round(Math.abs(raw) <= SLOT ? Math.max(0, raw) : raw + ARRIVAL);
  if (next === offset) return;
  offset = next;
  listeners.forEach((l) => l());
}

let lastWall = 0;
let lastMono = 0;

async function sample() {
  // The system clock was changed (or the computer slept) since the last sample: start over.
  const wall = Date.now();
  const mono = performance.now();
  if (lastWall && Math.abs(wall - lastWall - (mono - lastMono)) > 5000) samples.length = 0;
  [lastWall, lastMono] = [wall, mono];
  try {
    const block = await client.getBlock({ blockTag: "latest" });
    samples.push(Number(block.timestamp) - Date.now() / 1000);
    if (samples.length > WINDOW) samples.shift();
    settle();
  } catch {
    /* the next tick tries again */
  }
}

let started = false;

/** Starts reading Sepolia's clock: every 4 s for the first minute, then every 30 s. */
export function startChainClock() {
  if (started) return;
  started = true;
  let n = 0;
  const tick = () => {
    void sample().finally(() => {
      // Fresh start (first run, or the clock jumped): sample quickly again.
      n = samples.length <= 1 ? 1 : n + 1;
      setTimeout(tick, n < 12 ? 4000 : 30000);
    });
  };
  tick();
}

/** Current Sepolia time in seconds. */
export const chainNow = () => Math.floor(Date.now() / 1000 + offset);

/** Seconds this computer's clock trails Sepolia (negative when it runs ahead). */
export function useClockOffset() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => offset,
  );
}
