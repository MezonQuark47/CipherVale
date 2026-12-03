// Ciphervale bot service: lets anyone fill empty seats with bot players from the web app.
//   npm run serve            (PORT, ALLOWED_ORIGINS, MNEMONIC, SEPOLIA_RPC_URL from the environment)
// POST /fill {"gameId": "12", "count": 3}   seats free bot wallets at an open table and plays them
// GET  /health                              free bots and active tables
// Bots are ordinary players: each wallet only decrypts its own role. Nothing here decides outcomes.
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { BotWallet, publicClient, readGame } from "./bot.js";
import { BOT_INDICES, GAME, gameAbi } from "./config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);
// An empty value falls back to "*" instead of silently blocking every browser request.
const ORIGINS = (process.env.ALLOWED_ORIGINS?.trim() || "*").split(",").map((o) => o.trim().replace(/\/$/, ""));
const MIN_PLAYERS = 5;

const busy = new Map<number, string>(); // bot index -> game id
const tables = new Map<string, number[]>(); // game id -> bot indices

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
      await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "seatOf", args: [gameId, new BotWallet(i, `bot${i}`).address] }),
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

  const child = spawn(process.execPath, ["--import", "tsx", path.join(here, "index.ts"), "join", id, "--bots", chosen.join(",")], {
    cwd: path.resolve(here, ".."),
    stdio: "inherit",
  });
  const release = () => {
    chosen.forEach((i) => busy.delete(i));
    const rest = (tables.get(id) ?? []).filter((i) => !chosen.includes(i));
    if (rest.length) tables.set(id, rest);
    else tables.delete(id);
  };
  child.on("exit", release);
  // Never hold wallets forever, even if a table is abandoned.
  setTimeout(() => child.kill(), 2 * 60 * 60 * 1000).unref();

  console.log(`[serve] table #${id}: seating bots ${chosen.join(",")}`);
  return { status: 202, body: { seated: chosen.length, bots: chosen } };
}

createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") return send(res, 204, {});
  try {
    if (req.method === "GET" && req.url?.startsWith("/health")) {
      return send(res, 200, { ok: true, freeBots: BOT_INDICES.filter((i) => !busy.has(i)).length, tables: Object.fromEntries(tables) });
    }
    if (req.method === "POST" && req.url?.startsWith("/fill")) {
      const body = await readBody(req);
      const r = await fill(body.gameId, body.count);
      return send(res, r.status, r.body);
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 400, { error: String((e as Error)?.message ?? e).slice(0, 200) });
  }
}).listen(PORT, () => console.log(`[serve] bot service on :${PORT}, ${BOT_INDICES.length} bots, origins ${ORIGINS.join(" ")}`));
