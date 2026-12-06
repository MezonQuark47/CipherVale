// Ciphervale bot table runner, shared by the CLI (index.ts) and the bot service (serve.ts).
// Bots are ordinary players: each wallet only decrypts its own role and insights.

import type { Hex } from "viem";
import { BotWallet, readGame, publicClient, type GameView } from "./bot.js";
import { ABSTAIN, JESTER, ORACLE, ROLE_NAMES, SHADE, absorbTalk, dayLine, dayVote, newMemory, nightTarget, type Memory } from "./brain.js";
import { GAME, gameAbi } from "./config.js";
import { listen, speaker } from "./talk.js";

// A relay that refuses connections can make nostr-tools throw outside any promise; keep playing.
process.on("uncaughtException", (e) => console.error(`[uncaught] ${String((e as Error)?.message ?? e).slice(0, 160)}`));

const Phase = { None: 0, Lobby: 1, Night: 2, NightReveal: 3, Day: 4, DayReveal: 5, FinalReveal: 6, Ended: 7, Cancelled: 8 };
const PHASE_NAMES = Object.keys(Phase);
const NO_SEAT = 255;
const POLL_MS = 4000;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const log = (who: string, msg: string) => console.log(`${new Date().toISOString().slice(11, 19)} [${who}] ${msg}`);
export const short = (e: unknown) => String((e as Error)?.message ?? e).split(/\r?\n/)[0].slice(0, 160);

type Seated = { bot: BotWallet; seat: number; mem: Memory; spokeRound: number; say: (seat: number, text: string) => Promise<void> };

export async function joinAll(gameId: bigint, bots: BotWallet[], fee: bigint) {
  await Promise.all(
    bots.map(async (b) => {
      const seat = await seatOf(gameId, b);
      if (seat !== NO_SEAT) return log(b.label, `already in seat ${seat + 1}`);
      if (fee > 0n) await b.faucet().catch((e) => log(b.label, `faucet skipped: ${short(e)}`));
      // A lagging RPC node may not know a just-created table yet (WrongPhase 1, 0): retry briefly.
      for (let attempt = 1; ; attempt++) {
        try {
          if (fee > 0n) await b.payJoin(gameId, fee);
          else await b.game("join", [gameId]);
          break;
        } catch (e) {
          if (attempt >= 6 || !/WrongPhase/.test(String((e as Error)?.message))) throw e;
          await sleep(3000);
        }
      }
      log(b.label, `joined game #${gameId}`);
    }),
  );
}

export async function seatOf(gameId: bigint, b: BotWallet) {
  return Number(
    await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "seatOf", args: [gameId, b.address] }),
  );
}

export async function play(gameId: bigint, bots: BotWallet[], autoStart: boolean, opts: { min?: number; until?: number } = {}) {
  const seated: Seated[] = [];
  // Load-balanced RPCs can serve stale state, so seats are re-discovered every tick until all bots are found.
  const discover = async () => {
    for (const bot of bots) {
      if (seated.some((s) => s.bot === bot)) continue;
      const seat = await seatOf(gameId, bot).catch(() => NO_SEAT);
      if (seat === NO_SEAT) continue;
      seated.push({ bot, seat, mem: newMemory(), spokeRound: 0, say: speaker(gameId, bot.address) });
      log("runner", `${bot.label} plays seat ${seat + 1}`);
    }
  };
  await discover();
  log("runner", `playing game #${gameId}`);

  let lastPhaseKey = "";
  // Off-chain table talk (Nostr): bots read it to build suspicion.
  const talkSub = listen(gameId, ({ seat, text }) => {
    log(`seat${seat + 1}`, `says: ${text}`);
    for (const s of seated) if (s.seat !== seat) absorbTalk(s.mem, seat, text);
  });
  const busy = new Set<string>();
  const done = new Set<string>();
  let maxProgress = 0;

  try {
  for (;;) {
    if (opts.until && Date.now() > opts.until) return log("runner", `giving up on game #${gameId} (time limit)`);
    let g: GameView;
    try {
      if (seated.length < bots.length) await discover();
      if (!seated.length) {
        await sleep(POLL_MS);
        continue;
      }
      g = await readGame(gameId);
    } catch (e) {
      log("runner", `read failed: ${short(e)}`);
      await sleep(POLL_MS);
      continue;
    }
    // Skip ticks where a lagging RPC node returns an older game state than one we already saw.
    const progress = g.round * 10 + g.phase;
    if (progress < maxProgress) {
      await sleep(POLL_MS);
      continue;
    }
    maxProgress = progress;
    const key = `${g.phase}:${g.round}`;
    if (key !== lastPhaseKey) {
      lastPhaseKey = key;
      log("game", `phase ${PHASE_NAMES[g.phase]} round ${g.round} alive ${aliveSeats(g).map((s) => s + 1).join(",")}`);
    }
    if (g.phase === Phase.Cancelled) return log("game", "cancelled");
    if (g.phase === Phase.Ended) {
      await verifyNightLog(gameId, seated[0].bot).catch((e) => log("nightlog", short(e)));
      await claimAll(gameId, g, seated);
      return log("game", `ended, winner: ${g.winner === 1 ? "Village" : "Shades"}`);
    }

    // Each action runs at most once per phase (stale RPC reads must not trigger duplicate transactions).
    const run = (tag: string, fn: () => Promise<unknown>) => {
      const key = `${tag}@${g.phase}:${g.round}`;
      if (busy.has(tag) || done.has(key)) return;
      busy.add(tag);
      fn()
        .then(() => done.add(key))
        .catch((e) => log(tag, short(e)))
        .finally(() => busy.delete(tag));
    };

    // Lobby: the host bot starts once the table is full enough.
    if (g.phase === Phase.Lobby) {
      const host = seated.find((s) => s.bot.address.toLowerCase() === g.host.toLowerCase());
      const min = opts.min ?? 5;
      if (autoStart && host && g.playerCount >= min) run("start", async () => {
        await host.bot.game("startGame", [gameId]);
        log(host.bot.label, "started the game, roles dealt by FHE randomness");
      });
    }

    // Learn private info once roles exist.
    if (g.phase >= Phase.Night) {
      for (const s of seated) {
        if (s.mem.role < 0) run(`learn-${s.seat}`, () => learnRole(gameId, s));
      }
    }


    const alive = aliveSeats(g);
    const now = BigInt(Math.floor(Date.now() / 1000));
    const phaseOver = g.actedMask === g.aliveMask || now >= g.deadline;
    const keeper = seated.find((s) => alive.includes(s.seat)) ?? seated[0];

    if (g.phase === Phase.Night) {
      for (const s of seated) {
        if (!alive.includes(s.seat) || s.mem.role < 0 || g.actedMask & (1 << s.seat)) continue;
        run(`night-${s.seat}`, async () => {
          const target = nightTarget(s.mem, s.seat, alive, gameId, g.round);
          const { handle, inputProof } = await s.bot.encryptSeat(target);
          await s.bot.game("submitNightAction", [gameId, handle, inputProof]);
          if (s.mem.role === ORACLE) s.mem.lastInspect = { round: g.round, seat: target };
          log(s.bot.label, `night action sent (encrypted)`);
        });
      }
      if (phaseOver) run("close", () => keeper.bot.game("closeNight", [gameId]));
    }

    if (g.phase === Phase.Day) {
      for (const s of seated) {
        if (!alive.includes(s.seat) || s.mem.role < 0) continue;
        if (s.spokeRound !== g.round) {
          s.spokeRound = g.round;
          const victim = g.lastVictim === NO_SEAT ? null : g.lastVictim;
          run(`say-${s.seat}`, async () => {
            await sleep(1000 + Math.random() * 6000);
            await s.say(s.seat, dayLine(s.mem, s.seat, alive, victim, gameId, g.round, g.shadeCount - g.deadShades));
          });
        }
        if (g.actedMask & (1 << s.seat)) continue;
        // Give humans time to talk before bots vote.
        const elapsed = Number(g.daySeconds) - Number(g.deadline - now);
        if (elapsed < Math.min(45, g.daySeconds / 2)) continue;
        run(`vote-${s.seat}`, async () => {
          const target = dayVote(s.mem, s.seat, alive, gameId, g.round, g.shadeCount - g.deadShades);
          const { handle, inputProof } = await s.bot.encryptSeat(target);
          await s.bot.game("submitDayVote", [gameId, handle, inputProof]);
          log(s.bot.label, `secret ballot cast${target === ABSTAIN ? " (abstain)" : ""}`);
        });
      }
      if (phaseOver) run("close", () => keeper.bot.game("closeDay", [gameId]));
    }

    if (g.phase === Phase.NightReveal || g.phase === Phase.DayReveal || g.phase === Phase.FinalReveal) {
      run("reveal", () => reveal(gameId, g, keeper.bot));
    }

    // Oracle reads its insight after the night resolves.
    if (g.phase === Phase.Day) {
      for (const s of seated) {
        const li = s.mem.lastInspect;
        if (s.mem.role !== ORACLE || !li || s.mem.inspected.has(li.seat)) continue;
        run(`insight-${s.seat}`, async () => {
          const h = (await publicClient.readContract({
            address: GAME,
            abi: gameAbi,
            functionName: "insightHandle",
            args: [gameId, li.round, s.seat],
          })) as Hex;
          const v = (await s.bot.decrypt([h]))[h];
          s.mem.inspected.set(li.seat, v === true || v === 1n);
          log(s.bot.label, `(private) inspected seat ${li.seat + 1}: ${v ? "SHADE" : "not a Shade"}`);
        });
      }
    }

    await sleep(POLL_MS);
  }
  } finally {
    talkSub.close();
  }
}

async function learnRole(gameId: bigint, s: Seated) {
  const read = (fn: string) =>
    publicClient.readContract({ address: GAME, abi: gameAbi, functionName: fn, args: [gameId, s.seat] }) as Promise<Hex>;
  const [roleH, maskH] = await Promise.all([read("roleHandle"), read("shadeMaskHandle")]);
  const out = await s.bot.decrypt([roleH, maskH]);
  if (out[roleH] === undefined || out[roleH] === null) throw new Error("role not decryptable yet");
  s.mem.role = Number(out[roleH]);
  s.mem.shadeMask = Number(out[maskH] ?? 0);
  log(s.bot.label, `(private) my role is ${ROLE_NAMES[s.mem.role]}${s.mem.role === SHADE ? `, Shade mask ${s.mem.shadeMask.toString(2)}` : ""}`);
}

async function reveal(gameId: bigint, g: GameView, bot: BotWallet) {
  const handles = (await publicClient.readContract({
    address: GAME,
    abi: gameAbi,
    functionName: "getPendingHandles",
    args: [gameId],
  })) as Hex[];
  // A lagging RPC node can return an empty list right after the phase closed: that is not "done".
  if (!handles.length) throw new Error("pending handles not visible yet");
  const r = await bot.publicDecrypt(handles, 6, (m) => log(bot.label, m));
  const fn = g.phase === Phase.NightReveal ? "resolveNight" : g.phase === Phase.DayReveal ? "resolveDay" : "finalizeGame";
  await bot.game(fn, [gameId, r.abiEncodedClearValues, r.decryptionProof]);
  log(bot.label, `${fn}: KMS-signed result verified onchain`);
}

/** Publish the KMS-signed night log so the full game replay is verified onchain (anyone may do this once). */
async function verifyNightLog(gameId: bigint, bot: BotWallet) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const done = (await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "nightLogVerified", args: [gameId] })) as boolean;
    if (done) return log(bot.label, "night log already verified");
    const [keys, handles] = (await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "getNightLog", args: [gameId] })) as [number[], Hex[]];
    if (!keys.length) {
      // Nobody acted at night: the empty log is recorded without a decryption.
      await bot.game("verifyNightLog", [gameId, "0x", "0x"]);
      return log(bot.label, "empty night log recorded onchain");
    }
    if (!handles.length) {
      await sleep(3000);
      continue;
    }
    try {
      const r = await bot.publicDecrypt(handles, 3, (m) => log(bot.label, m));
      await bot.game("verifyNightLog", [gameId, r.abiEncodedClearValues, r.decryptionProof]);
      return log(bot.label, `night log (${handles.length} actions) verified onchain`);
    } catch (e) {
      log("nightlog", short(e));
      await sleep(4000);
    }
  }
}

async function claimAll(gameId: bigint, g: GameView, seated: Seated[]) {
  if (g.entryFee === 0n) return;
  const roles = (await publicClient.readContract({
    address: GAME,
    abi: gameAbi,
    functionName: "getRevealedRoles",
    args: [gameId],
  })) as number[];
  for (const s of seated) {
    const role = Number(roles[s.seat]);
    const won = role === JESTER ? g.jesterWon : (role === SHADE ? 2 : 1) === g.winner;
    if (!won) continue;
    await s.bot.game("claim", [gameId]).then(
      () => log(s.bot.label, "claimed share of the pot"),
      (e) => log(s.bot.label, `claim: ${short(e)}`),
    );
  }
}

function aliveSeats(g: GameView) {
  const out: number[] = [];
  for (let s = 0; s < g.playerCount; s++) if (g.aliveMask & (1 << s)) out.push(s);
  return out;
}
