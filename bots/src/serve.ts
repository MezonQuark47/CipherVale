// Ciphervale bot service: a small gas faucet for browser bots and new players.
//   npm run serve            (PORT, ALLOWED_ORIGINS, MNEMONIC, SEPOLIA_RPC_URL from the environment)
// POST /fund {"gameId": "12", "addresses": ["0x…", …]}
//                                            sends a little Sepolia gas to browser bots for the empty seats of an
//                                            open free table (bots play inside the player's tab, see
//                                            frontend/src/lib/browserBots.ts; they send what is left back at the end)
// POST /drip {"address": "0x…"}              sends a new player enough Sepolia gas for a few games
//                                            (only when their balance is low; once a day per address and per IP)
// POST /fill {"gameId": "12", "count": 3}   seats server-side bot wallets and plays them (needs a real CPU;
//                                            off unless SERVER_BOTS=on)
// GET  /health                              faucet address, free bots and active tables
// Both faucets send real test ETH and CORS does not stop scripts, so every drip is bound to budgets:
// per table, per client IP, per hour and per day, and player drips pause while the funder runs low.
// Bots are ordinary players: each wallet only decrypts its own role. Nothing here decides outcomes.
// All tables are played in this one process, sharing a single FHE engine (see bot.ts); the FHE code
// is only loaded once the first table is filled. On a small CPU heavy FHE work can block the event
// loop for a while, so deploy without an HTTP health check (render.yaml): a TCP check still passes.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createWalletClient, formatEther, http, isAddress, parseEther, type Address } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { botAddress, publicClient, readGame } from "./chain.js";
import { BOT_INDICES, GAME, RPC_URL, gameAbi, mnemonic } from "./config.js";

const PORT = Number(process.env.PORT ?? 8787);
/** Server-side bots need a real CPU (FHE input proofs); the web app uses browser bots instead. */
const SERVER_BOTS = process.env.SERVER_BOTS === "on";
// An empty value falls back to "*" instead of silently blocking every browser request.
const ORIGINS = (process.env.ALLOWED_ORIGINS?.trim() || "*").split(",").map((o) => o.trim().replace(/\/$/, ""));
const MIN_PLAYERS = 5;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const env = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

/** Counts events in a sliding window; `book` reserves before sending so parallel requests cannot overspend. */
class Budget {
  private times: number[] = [];
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}
  left(now = Date.now()) {
    while (this.times.length && this.times[0] <= now - this.windowMs) this.times.shift();
    return this.limit - this.times.length;
  }
  book(n: number, now = Date.now()) {
    for (let i = 0; i < n; i++) this.times.push(now);
  }
  refund(n: number) {
    if (n > 0) this.times.splice(-n, n);
  }
}
const ipBudgets = new Map<string, Budget>();
const ipBudget = (scope: string, ip: string, limit: number) => {
  const key = `${scope}:${ip}`;
  let b = ipBudgets.get(key);
  if (!b) ipBudgets.set(key, (b = new Budget(limit, DAY)));
  return b;
};

let ipHeadersLogged = false;
/**
 * The caller's IP. Render serves through Cloudflare, which sets CF-Connecting-IP to the real client.
 * X-Forwarded-For may carry entries the client wrote itself, so only its last hop (added by the proxy
 * in front of this process) is a fallback. Which headers arrive is logged once, to check after a deploy.
 */
function clientIp(req: IncomingMessage) {
  const header = (name: string) => {
    const v = req.headers[name];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const hops = header("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  if (!ipHeadersLogged) {
    ipHeadersLogged = true;
    console.log(`[serve] client IP headers: cf-connecting-ip=${Boolean(header("cf-connecting-ip"))} true-client-ip=${Boolean(header("true-client-ip"))} x-forwarded-for hops=${hops.length}`);
  }
  return header("cf-connecting-ip") ?? header("true-client-ip") ?? hops[hops.length - 1] ?? req.socket.remoteAddress ?? "?";
}

const funder = mnemonicToAccount(mnemonic(), { addressIndex: 0 });
const funderWallet = createWalletClient({ account: funder, chain: sepolia, transport: http(RPC_URL) });
// One funding job at a time keeps the funder's nonces in order.
let funding: Promise<unknown> = Promise.resolve();

// Gas for browser bots. Sepolia gas is nearly free; 0.001 ETH lasts a bot a whole game, and bots send
// what is left back when the game ends.
const DRIP = parseEther(process.env.BOT_DRIP_ETH ?? "0.001");
const MAX_PER_REQUEST = 7;
const botHour = new Budget(env("BOT_DRIPS_PER_HOUR", 60), HOUR);
const botDay = new Budget(env("BOT_DRIPS_PER_DAY", 150), DAY);
const BOT_DRIPS_PER_IP_DAY = env("BOT_DRIPS_PER_IP_DAY", 28);
/** Bot addresses funded per table: never more than the table has seats for. */
const fundedForGame = new Map<string, Set<string>>();

async function fund(gameIdRaw: unknown, raw: unknown, ip: string) {
  const list = [...new Set(Array.isArray(raw) ? raw.filter((a): a is Address => typeof a === "string" && isAddress(a)).map((a) => a.toLowerCase() as Address) : [])];
  if (!list.length || list.length > MAX_PER_REQUEST) return { status: 400, body: { error: `Send 1 to ${MAX_PER_REQUEST} addresses.` } };
  if (typeof gameIdRaw !== "string" && typeof gameIdRaw !== "number") return { status: 400, body: { error: "Say which table the bots are for." } };
  const gameId = BigInt(String(gameIdRaw));

  // Bots are only funded for the empty seats of an open free table.
  let g = await readGame(gameId);
  for (let i = 0; i < 6 && g.phase === 0; i++) {
    await new Promise((r) => setTimeout(r, 2000)); // a just-created table may not be visible on a lagging node yet
    g = await readGame(gameId);
  }
  if (g.phase !== 1) return { status: 409, body: { error: "This table is not gathering players." } };
  if (g.entryFee > 0n) return { status: 409, body: { error: "Bots only join free tables." } };
  const id = gameId.toString();
  const known = fundedForGame.get(id) ?? new Set<string>();
  const fresh = list.filter((a) => !known.has(a));
  if (known.size + fresh.length > g.maxPlayers - 1) return { status: 409, body: { error: "This table has no more seats for bots." } };

  const now = Date.now();
  const perIp = ipBudget("bots", ip, BOT_DRIPS_PER_IP_DAY);
  if (Math.min(botHour.left(now), botDay.left(now), perIp.left(now)) < fresh.length) {
    return { status: 429, body: { error: "The bot faucet is resting. Try again later." } };
  }
  botHour.book(fresh.length, now);
  botDay.book(fresh.length, now);
  perIp.book(fresh.length, now);
  fresh.forEach((a) => known.add(a));
  fundedForGame.set(id, known);

  const job = funding.then(async () => {
    const sent: string[] = [];
    for (const to of list) {
      const balance = await publicClient.getBalance({ address: to });
      if (balance >= DRIP / 2n) continue;
      sent.push(await funderWallet.sendTransaction({ to, value: DRIP }));
    }
    if (sent.length) await publicClient.waitForTransactionReceipt({ hash: sent[sent.length - 1] as `0x${string}` });
    return sent;
  });
  funding = job.catch(() => undefined);
  let sent: string[];
  try {
    sent = await job;
  } catch (e) {
    // Let the player try again: give the booked budget and seats back.
    [botHour, botDay, perIp].forEach((b) => b.refund(fresh.length));
    fresh.forEach((a) => known.delete(a));
    throw e;
  }
  console.log(`[serve] table #${id}: funded ${sent.length}/${list.length} browser bots`);
  return { status: 200, body: { funded: sent.length, each: formatEther(DRIP) } };
}

// Gas for players who arrive with an empty Sepolia wallet. Hosting and playing a few games costs far
// less than this at normal Sepolia gas prices.
const PLAYER_DRIP = parseEther(process.env.PLAYER_DRIP_ETH ?? "0.005");
const PLAYER_LOW = PLAYER_DRIP / 2n;
/** Player drips stop below this funder balance, so browser bots keep their gas. */
const PLAYER_RESERVE = parseEther(process.env.PLAYER_DRIP_RESERVE_ETH ?? "0.05");
const playerHour = new Budget(env("PLAYER_DRIPS_PER_HOUR", 20), HOUR);
const playerDay = new Budget(env("PLAYER_DRIPS_PER_DAY", 30), DAY);
const lastByAddress = new Map<string, number>();

async function drip(raw: unknown, ip: string) {
  if (typeof raw !== "string" || !isAddress(raw)) return { status: 400, body: { error: "Send one wallet address." } };
  const to = raw as Address;
  const now = Date.now();
  const balance = await publicClient.getBalance({ address: to });
  if (balance >= PLAYER_LOW) return { status: 200, body: { funded: false, reason: "enough", balance: formatEther(balance) } };

  const key = to.toLowerCase();
  if (now - (lastByAddress.get(key) ?? 0) < DAY) return { status: 429, body: { error: "This wallet already got gas today." } };
  const perIp = ipBudget("players", ip, 3);
  if (perIp.left(now) < 1) return { status: 429, body: { error: "Gas was already sent to three wallets from here today." } };
  if (playerHour.left(now) < 1 || playerDay.left(now) < 1) return { status: 429, body: { error: "The gas drip is resting. Try again in a while, or use a public faucet." } };
  if ((await publicClient.getBalance({ address: funder.address })) < PLAYER_RESERVE + PLAYER_DRIP) {
    return { status: 503, body: { error: "The gas drip is running low. Please use a public Sepolia faucet." } };
  }

  // Book the drip before sending, so parallel requests cannot pass the checks twice.
  lastByAddress.set(key, now);
  perIp.book(1, now);
  playerHour.book(1, now);
  playerDay.book(1, now);
  const job = funding.then(async () => {
    const hash = await funderWallet.sendTransaction({ to, value: PLAYER_DRIP });
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  });
  funding = job.catch(() => undefined);
  try {
    const hash = await job;
    console.log(`[serve] dripped ${formatEther(PLAYER_DRIP)} ETH to player ${to}`);
    return { status: 200, body: { funded: true, amount: formatEther(PLAYER_DRIP), tx: hash } };
  } catch (e) {
    // Nothing was sent: let them try again.
    lastByAddress.delete(key);
    perIp.refund(1);
    playerHour.refund(1);
    playerDay.refund(1);
    throw e;
  }
}

const busy = new Map<number, string>(); // bot index -> game id
const tables = new Map<string, number[]>(); // game id -> bot indices

function release(gameId: string, indices: number[]) {
  indices.forEach((i) => busy.delete(i));
  const rest = (tables.get(gameId) ?? []).filter((i) => !indices.includes(i));
  if (rest.length) tables.set(gameId, rest);
  else tables.delete(gameId);
}


function cors(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin ?? "";
  const allowed = ORIGINS.includes("*") ? "*" : ORIGINS.includes(origin) ? origin : "";
  if (allowed) res.setHeader("Access-Control-Allow-Origin", allowed);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2048) throw new Error("body too large");
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

async function fill(gameIdRaw: unknown, countRaw: unknown) {
  const gameId = BigInt(String(gameIdRaw ?? ""));
  // A just-created table may not be visible on a lagging RPC node yet.
  let g = await readGame(gameId);
  for (let i = 0; i < 6 && g.phase === 0; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    g = await readGame(gameId);
  }
  if (g.phase !== 1) return { status: 409, body: { error: "This table is not gathering players." } };

  const idle = BOT_INDICES.filter((i) => !busy.has(i));
  // Bots already seated here but not being played (e.g. after a service restart) are picked up again.
  const seatedHere: number[] = [];
  for (const i of idle) {
    const seat = Number(
      await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "seatOf", args: [gameId, botAddress(i)] }),
    );
    if (seat !== 255) seatedHere.push(i);
  }
  const free = idle.filter((i) => !seatedHere.includes(i));
  const room = g.maxPlayers - g.playerCount;
  const wanted = countRaw !== undefined ? Number(countRaw) : Math.max(1, MIN_PLAYERS - g.playerCount);
  const n = Math.max(0, Math.min(free.length, room, wanted));
  if (n === 0 && !seatedHere.length) {
    return { status: 503, body: { error: free.length ? "The table is full." : "All bots are busy at other tables. Try again soon." } };
  }

  const chosen = [...seatedHere, ...free.slice(0, n)];
  const id = gameId.toString();
  chosen.forEach((i) => busy.set(i, id));
  tables.set(id, [...(tables.get(id) ?? []), ...chosen]);

  void playTable(id, gameId, chosen, g.entryFee);
  console.log(`[serve] table #${id}: seating bots ${chosen.join(",")}`);
  return { status: 202, body: { seated: chosen.length, bots: chosen } };
}

createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") return send(res, 204, {});
  try {
    if (req.method === "GET" && req.url?.startsWith("/health")) {
      return send(res, 200, {
        ok: true,
        // Browser bots send their leftover gas back here when their game ends.
        funder: funder.address,
        serverBots: SERVER_BOTS,
        freeBots: BOT_INDICES.filter((i) => !busy.has(i)).length,
        tables: Object.fromEntries(tables),
        rssMB: Math.round(process.memoryUsage().rss / 1e6),
      });
    }
    if (req.method === "POST" && req.url?.startsWith("/fund")) {
      const body = await readBody(req);
      const r = await fund(body.gameId, body.addresses, clientIp(req));
      return send(res, r.status, r.body);
    }
    if (req.method === "POST" && req.url?.startsWith("/drip")) {
      const body = await readBody(req);
      const r = await drip(body.address, clientIp(req));
      return send(res, r.status, r.body);
    }
    if (SERVER_BOTS && req.method === "POST" && req.url?.startsWith("/fill")) {
      const body = await readBody(req);
      const r = await fill(body.gameId, body.count);
      return send(res, r.status, r.body);
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 400, { error: String((e as Error)?.message ?? e).slice(0, 200) });
  }
}).listen(PORT, () => console.log(`[serve] bot service on :${PORT}, ${BOT_INDICES.length} bots, origins ${ORIGINS.join(" ")}`));

/** Lazily loads the FHE bot code and plays one table; frees the bots when done. */
async function playTable(id: string, gameId: bigint, indices: number[], entryFee: bigint) {
  const { BotWallet } = await import("./bot.js");
  const { joinAll, log, play, short } = await import("./runner.js");
  const bots = indices.map((i) => new BotWallet(i, `bot${i}`));
  try {
    await joinAll(gameId, bots, entryFee);
    await play(gameId, bots, false, { until: Date.now() + 2 * 60 * 60 * 1000 });
  } catch (e) {
    log("serve", `table #${id}: ${short(e)}`);
  } finally {
    release(id, indices);
  }
}
