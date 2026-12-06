// Timers that keep running while the tab is in the background.
//
// Browsers throttle main-thread timers in hidden tabs (Chrome: at most once a minute after five
// minutes hidden). Bots play from this tab and the table must notice a new phase while the player
// is in another tab, so waits are timed by a tiny dedicated worker, whose timers are not throttled
// that hard. Falls back to plain setTimeout if a worker cannot be created.

const SOURCE = `onmessage = (e) => { const [id, ms] = e.data; setTimeout(() => postMessage(id), ms); };`;

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, () => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = (e: MessageEvent<number>) => {
      const done = waiting.get(e.data);
      waiting.delete(e.data);
      done?.();
    };
    worker.onerror = () => {
      // Release everyone still waiting and use plain timers from now on.
      worker = null;
      waiting.forEach((done) => done());
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Resolves after `ms`, also in a background tab. */
export function sleep(ms: number): Promise<void> {
  const w = getWorker();
  if (!w) return new Promise((r) => setTimeout(r, ms));
  return new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    w.postMessage([id, ms]);
  });
}

/** Calls `fn` every `ms` until the returned function is called. */
export function every(ms: number, fn: () => void): () => void {
  let on = true;
  void (async () => {
    while (on) {
      await sleep(ms);
      if (on) fn();
    }
  })();
  return () => {
    on = false;
  };
}
