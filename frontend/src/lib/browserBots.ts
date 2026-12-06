// Bot players that run inside the player's own tab.
//
// Each bot is an ordinary player: a throwaway wallet created in this browser that only decrypts what
// the contract allows for its own address (its role, its fellow-Shade mask, its Oracle insights).
// Encryption and public decryption use the page's Zama SDK (multithreaded WASM, fast on a desktop);
// each bot gets a small SDK of its own only to sign its decryption permit. The bot service only sends
// each throwaway wallet a little Sepolia gas.
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { sepolia as sepoliaFhe } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createPublicClient, createWalletClient, isAddress, type Address, type Hex, type WalletClient } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { GAME, GAME_ABI, rpcTransport } from "../config";
import { BOT_SERVICE } from "./bots";
import {
  ABSTAIN,
  ORACLE,
  ROLE_NAMES,
  absorbTalk,
  dayLine,
  dayVote,
  newMemory,
  nightTarget,
  type Memory,
} from "./bots/brain";
import { Phase, parseGame, type GameView } from "./game";
import { getPool, talkTopic, TALK_KIND, TALK_RELAYS } from "./talk";
// Bots keep their pace while the player looks at another tab.
import { chainNow } from "./clock";
import { sleep } from "./ticker";

const NO_SEAT = 255;
const POLL_MS = 4000;
const ZERO = ("0x" + "0".repeat(64)) as Hex;
const publicClient = createPublicClient({ chain: sepolia, transport: rpcTransport() });
const short = (e: unknown) => String((e as Error)?.message ?? e).split(/\r?\n/)[0].slice(0, 140);

// ---------------------------------------------------------------------------------------------
// Throwaway bot wallets, remembered per table so a reload resumes the same bots.
// ---------------------------------------------------------------------------------------------

const storeKey = (gameId: bigint) => `cv:bots:${GAME}:${gameId}`;

export function storedBotKeys(gameId: bigint): Hex[] {
  try {
    const raw = localStorage.getItem(storeKey(gameId));
    return raw ? (JSON.parse(raw) as Hex[]) : [];
  } catch {
    return [];
  }
}

function storeBotKeys(gameId: bigint, keys: Hex[]) {
  try {
    localStorage.setItem(storeKey(gameId), JSON.stringify(keys));
  } catch {
    /* storage unavailable: bots only live for this page */
  }
}

export function botAddresses(keys: Hex[]): Address[] {
  return keys.map((k) => privateKeyToAccount(k).address);
}

// ---------------------------------------------------------------------------------------------
// One bot
// ---------------------------------------------------------------------------------------------

class Bot {
  readonly account: PrivateKeyAccount;
  readonly wallet: WalletClient;
  readonly label: string;
  private permitSdk: ZamaSDK | null = null;
  private permitted = false;
  private talkKey = generateSecretKey();
  seat = NO_SEAT;
  mem: Memory = newMemory();
  spokeRound = 0;

  constructor(key: Hex, index: number) {
    this.account = privateKeyToAccount(key);
    this.wallet = createWalletClient({ account: this.account, chain: sepolia, transport: rpcTransport() });
    this.label = `bot ${index + 1}`;
  }

  get address() {
    return this.account.address;
  }

  async write(functionName: string, args: unknown[]) {
    const hash = await this.wallet.writeContract({
      address: GAME,
      abi: GAME_ABI,
      functionName,
      args,
      account: this.account,
      chain: sepolia,
    } as Parameters<WalletClient["writeContract"]>[0]);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted`);
    return receipt;
  }

  /** User decryption of values this bot's address may read. */
  async decrypt(handles: Hex[]): Promise<Record<string, unknown>> {
    const live = handles.filter((h) => h && h !== ZERO);
    if (!live.length) return {};
    this.permitSdk ??= new ZamaSDK(
      createConfig({
        chains: [sepoliaFhe],
        publicClient,
        walletClient: this.wallet,
        relayers: { [sepoliaFhe.id]: web() },
        storage: memoryStorage,
      }),
    );
    if (!this.permitted) {
      await this.permitSdk.permits.grantPermit([GAME]);
      this.permitted = true;
    }
    return this.permitSdk.decryption.decryptValues(live.map((h) => ({ encryptedValue: h, contractAddress: GAME })));
  }

  async say(gameId: bigint, text: string) {
    const ev = finalizeEvent(
      {
        kind: TALK_KIND,
        created_at: chainNow(),
        tags: [["t", talkTopic(gameId)]],
        content: JSON.stringify({ g: gameId.toString(), s: this.seat, a: this.address, m: text.slice(0, 280) }),
      },
      this.talkKey,
    );
    await Promise.any(getPool().publish(TALK_RELAYS, ev));
  }

  /** Sends what is left of the faucet's gas back to it (keeps only the cost of this transfer). */
  async sweep(to: Address) {
    const balance = await publicClient.getBalance({ address: this.address });
    const { maxFeePerGas } = await publicClient.estimateFeesPerGas();
    const maxFee = maxFeePerGas * 2n;
    const reserve = 21_000n * maxFee;
    if (balance <= reserve * 2n) return;
    await this.wallet.sendTransaction({ account: this.account, chain: sepolia, to, value: balance - reserve, gas: 21_000n, maxFeePerGas: maxFee });
  }

  dispose() {
    try {
      this.permitSdk?.dispose();
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------------------------
// A table played by browser bots
// ---------------------------------------------------------------------------------------------

export type BotStatus = { line: string; at: number };

export class BrowserBotTable {
  private bots: Bot[];
  private stopped = false;
  private busy = new Set<string>();
  private done = new Set<string>();
  private maxProgress = 0;
  private talkSub: { close: () => void } | null = null;

  private readonly gameId: bigint;
  private readonly shared: ZamaSDK;
  private readonly onStatus: (s: BotStatus) => void;

  constructor(gameId: bigint, keys: Hex[], shared: ZamaSDK, onStatus: (s: BotStatus) => void) {
    this.gameId = gameId;
    this.shared = shared;
    this.onStatus = onStatus;
    this.bots = keys.map((k, i) => new Bot(k, i));
  }

  private status(line: string) {
    this.onStatus({ line, at: Date.now() });
  }

  stop() {
    this.stopped = true;
    this.talkSub?.close();
    this.bots.forEach((b) => b.dispose());
  }

  /** Encrypted input bound to the bot's address, generated by the page's SDK. */
  private async encryptFor(bot: Bot, seat: number) {
    const r = await this.shared.encrypt({
      values: [{ type: "euint8", value: BigInt(seat) }],
      contractAddress: GAME,
      userAddress: bot.address,
    });
    return [r.encryptedValues[0], r.inputProof] as const;
  }

  private async publicDecrypt(handles: Hex[]) {
    for (let i = 1; ; i++) {
      try {
        return await Promise.race([
          this.shared.decryption.decryptPublicValues(handles),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("verdict timed out")), 20_000)),
        ]);
      } catch (e) {
        if (i >= 5) throw e;
        await sleep(2000);
      }
    }
  }

  /** Join the table (free tables only). Skips bots that already sit here. */
  async join() {
    for (const [k, bot] of this.bots.entries()) {
      if (this.stopped) return;
      const seat = Number(await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "seatOf", args: [this.gameId, bot.address] }));
      if (seat !== NO_SEAT) continue;
      this.status(`Bot ${k + 1} of ${this.bots.length} is sitting down…`);
      // The faucet's transfer may not be visible yet on a lagging load-balanced RPC node.
      for (let i = 0; i < 20; i++) {
        if ((await publicClient.getBalance({ address: bot.address })) > 0n) break;
        await sleep(3000);
      }
      for (let attempt = 1; ; attempt++) {
        try {
          await bot.write("join", [this.gameId]);
          break;
        } catch (e) {
          if (attempt >= 8 || !/WrongPhase|reverted|nonce|insufficient|exceeds the balance|gas/i.test(short(e))) throw e;
          await sleep(4000);
        }
      }
    }
  }

  async play() {
    this.talkSub = getPool().subscribeMany(
      TALK_RELAYS,
      { kinds: [TALK_KIND], "#t": [talkTopic(this.gameId)], since: chainNow() - 3600 },
      {
        onevent: (ev) => {
          try {
            const c = JSON.parse(ev.content) as { s?: number; m?: string };
            if (typeof c.s !== "number" || typeof c.m !== "string") return;
            for (const b of this.bots) if (b.seat !== c.s) absorbTalk(b.mem, c.s, c.m);
          } catch {
            /* ignore malformed talk */
          }
        },
      },
    );

    while (!this.stopped) {
      try {
        await this.tick();
      } catch (e) {
        this.status(`waiting: ${short(e)}`);
      }
      await sleep(POLL_MS);
    }
  }

  private async tick() {
    for (const b of this.bots) {
      if (b.seat === NO_SEAT) {
        b.seat = Number(await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "seatOf", args: [this.gameId, b.address] }));
      }
    }
    const seated = this.bots.filter((b) => b.seat !== NO_SEAT);
    if (!seated.length) return;

    const raw = (await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "getGame", args: [this.gameId] })) as Record<string, unknown>;
    const g = parseGame(this.gameId, raw);
    // A lagging RPC node may answer with an older state; never step backwards.
    const progress = g.round * 10 + g.phase;
    if (progress < this.maxProgress) return;
    this.maxProgress = progress;

    if (g.phase === Phase.Cancelled) return this.finish("The table was cancelled.");
    if (g.phase === Phase.Ended) {
      await this.verifyNightLog(seated[0]).catch(() => undefined);
      return this.finish("The game is over. Bots have left the table.");
    }
    if (this.stopped) return;

    const run = (tag: string, fn: () => Promise<unknown>) => {
      const key = `${tag}@${g.phase}:${g.round}`;
      if (this.busy.has(tag) || this.done.has(key)) return;
      this.busy.add(tag);
      fn()
        .then(() => this.done.add(key))
        .catch((e) => this.status(`${tag}: ${short(e)}`))
        .finally(() => this.busy.delete(tag));
    };

    const alive = aliveSeats(g);
    const now = chainNow();
    const phaseOver = g.actedMask === g.aliveMask || now >= g.deadline;
    const keeper = seated.find((b) => alive.includes(b.seat)) ?? seated[0];
    const aliveShades = g.shadeCount - g.deadShades;

    if (g.phase >= Phase.Night) {
      for (const b of seated) if (b.mem.role < 0) run(`learn-${b.seat}`, () => this.learnRole(b));
    }

    if (g.phase === Phase.Night) {
      for (const b of seated) {
        if (!alive.includes(b.seat) || b.mem.role < 0 || g.actedMask & (1 << b.seat)) continue;
        run(`night-${b.seat}`, async () => {
          const target = nightTarget(b.mem, b.seat, alive, this.gameId, g.round);
          const [handle, proof] = await this.encryptFor(b, target);
          await b.write("submitNightAction", [this.gameId, handle, proof]);
          if (b.mem.role === ORACLE) b.mem.lastInspect = { round: g.round, seat: target };
          this.status(`${b.label} sealed a night action`);
        });
      }
      if (phaseOver) run("close", () => keeper.write("closeNight", [this.gameId]));
    }

    if (g.phase === Phase.Day) {
      for (const b of seated) {
        if (!alive.includes(b.seat) || b.mem.role < 0) continue;
        if (b.spokeRound !== g.round) {
          b.spokeRound = g.round;
          const victim = g.lastVictim === NO_SEAT ? null : g.lastVictim;
          run(`say-${b.seat}`, async () => {
            await sleep(1500 + Math.random() * 6000);
            await b.say(this.gameId, dayLine(b.mem, b.seat, alive, victim, this.gameId, g.round, aliveShades));
          });
        }
        if (g.actedMask & (1 << b.seat)) continue;
        // Give humans time to talk before bots vote.
        const elapsed = g.daySeconds - (g.deadline - now);
        if (elapsed < Math.min(45, g.daySeconds / 2)) continue;
        run(`vote-${b.seat}`, async () => {
          const target = dayVote(b.mem, b.seat, alive, this.gameId, g.round, aliveShades);
          const [handle, proof] = await this.encryptFor(b, target);
          await b.write("submitDayVote", [this.gameId, handle, proof]);
          this.status(`${b.label} cast a sealed ballot${target === ABSTAIN ? " (abstain)" : ""}`);
        });
        // The Oracle reads last night's vision once it is day.
        const li = b.mem.lastInspect;
        if (b.mem.role === ORACLE && li && !b.mem.inspected.has(li.seat)) {
          run(`insight-${b.seat}`, async () => {
            const h = (await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "insightHandle", args: [this.gameId, li.round, b.seat] })) as Hex;
            const v = (await b.decrypt([h]))[h];
            b.mem.inspected.set(li.seat, v === true || v === 1n);
          });
        }
      }
      if (phaseOver) run("close", () => keeper.write("closeDay", [this.gameId]));
    }

    if (g.phase === Phase.NightReveal || g.phase === Phase.DayReveal || g.phase === Phase.FinalReveal) {
      run("reveal", async () => {
        const handles = (await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "getPendingHandles", args: [this.gameId] })) as Hex[];
        // A lagging RPC node can return an empty list right after the phase closed: that is not "done".
        if (!handles.length) throw new Error("verdict not visible yet");
        const r = await this.publicDecrypt(handles);
        const fn = g.phase === Phase.NightReveal ? "resolveNight" : g.phase === Phase.DayReveal ? "resolveDay" : "finalizeGame";
        await keeper.write(fn, [this.gameId, r.abiEncodedClearValues, r.decryptionProof]);
        this.status("a verdict was unsealed and verified onchain");
      });
    }
  }

  private async learnRole(b: Bot) {
    const read = (fn: string) =>
      publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: fn, args: [this.gameId, b.seat] }) as Promise<Hex>;
    const [roleH, maskH] = await Promise.all([read("roleHandle"), read("shadeMaskHandle")]);
    const out = await b.decrypt([roleH, maskH]);
    if (out[roleH] === undefined || out[roleH] === null) throw new Error("role not decryptable yet");
    b.mem.role = Number(out[roleH]);
    b.mem.shadeMask = Number(out[maskH] ?? 0);
    console.debug(`[bots] ${b.label} privately learned its role (${ROLE_NAMES[b.mem.role] ?? "?"})`);
    this.status(`${b.label} broke its seal`);
  }

  private async verifyNightLog(bot: Bot) {
    const done = (await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "nightLogVerified", args: [this.gameId] })) as boolean;
    if (done) return;
    const [keys, handles] = (await publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "getNightLog", args: [this.gameId] })) as [number[], Hex[]];
    // Nobody acted at night: the empty log is recorded without a decryption.
    if (!keys.length) return void (await bot.write("verifyNightLog", [this.gameId, "0x", "0x"]));
    if (!handles.length) return;
    const r = await this.publicDecrypt(handles);
    await bot.write("verifyNightLog", [this.gameId, r.abiEncodedClearValues, r.decryptionProof]);
  }

  private async finish(line: string) {
    if (this.stopped) return;
    this.stopped = true;
    this.status(line);
    // Unused gas goes back to the faucet, so the next table can have it.
    const funder = await botServiceFunder();
    if (funder) await Promise.allSettled(this.bots.map((b) => b.sweep(funder)));
    this.stop();
  }
}

function aliveSeats(g: GameView) {
  const out: number[] = [];
  for (let s = 0; s < g.playerCount; s++) if (g.aliveMask & (1 << s)) out.push(s);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Creating and funding bots
// ---------------------------------------------------------------------------------------------

/**
 * Makes sure `extra` more bots will sit at the table: bots created earlier that never got a seat
 * are reused first, then new throwaway wallets are created. Asks the bot service for a little gas.
 */
export async function createAndFundBots(gameId: bigint, extra: number, onStep?: (step: "waking" | "funding") => void): Promise<Hex[]> {
  onStep?.("waking");
  await wakeBotService();
  const keys = [...storedBotKeys(gameId)];
  const seats = await Promise.all(
    botAddresses(keys).map(
      (a) => publicClient.readContract({ address: GAME, abi: GAME_ABI, functionName: "seatOf", args: [gameId, a] }) as Promise<number>,
    ),
  );
  const seated = seats.filter((s) => Number(s) !== NO_SEAT).length;
  while (keys.length < seated + extra) keys.push(generatePrivateKey());
  storeBotKeys(gameId, keys);
  onStep?.("funding");
  let res: Response;
  try {
    res = await fetch(`${BOT_SERVICE}/fund`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // The faucet only funds bots for the empty seats of an open free table.
      body: JSON.stringify({ gameId: gameId.toString(), addresses: botAddresses(keys) }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error("The bot service did not answer. It runs on a free server that sleeps when idle — try again in a minute.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The bot service answered ${res.status}. Try again in a minute.`);
  return keys;
}


let waking: Promise<boolean> | null = null;
let funderAddress: Address | null = null;
/**
 * The bot service runs on a free server that sleeps after 15 idle minutes and needs up to a minute to wake.
 * Called as soon as an open table is shown, so the wait usually happens before anyone presses the button.
 */
export function wakeBotService(): Promise<boolean> {
  if (!BOT_SERVICE) return Promise.resolve(false);
  waking ??= fetch(`${BOT_SERVICE}/health`, { signal: AbortSignal.timeout(90_000) })
    .then(async (r) => {
      const body = (await r.json().catch(() => ({}))) as { funder?: string };
      if (body.funder && isAddress(body.funder)) funderAddress = body.funder;
      return r.ok;
    })
    .catch(() => false)
    .finally(() => setTimeout(() => (waking = null), 5 * 60_000));
  return waking;
}

/** The faucet's address, where bots return unused gas (null if the service is unknown or asleep). */
async function botServiceFunder(): Promise<Address | null> {
  if (!funderAddress) await wakeBotService();
  return funderAddress;
}
