import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { ZamaSDK } from "@zama-fhe/sdk";
import { useCallback, useEffect, useState } from "react";
import { BaseError, ContractFunctionRevertedError, encodeAbiParameters, type Address, type Hex } from "viem";
import { useAccount, useConnection, usePublicClient, useReadContracts, useSwitchChain, useWriteContract } from "wagmi";
import { sepolia } from "wagmi/chains";
import { DEPLOY_BLOCK, GAME, GAME_ABI, TOKEN, TOKEN_ABI, zamaConfig } from "../config";
import { chainNow } from "./clock";

/**
 * The wallet may sit on any network (e.g. BNB Chain). Before anything is signed we move it to
 * Sepolia; every write also pins chainId so a transaction can never be prompted on another chain.
 */
export function useEnsureSepolia() {
  const { chainId } = useConnection();
  const { mutateAsync: switchChain } = useSwitchChain();
  return useCallback(async () => {
    if (chainId !== sepolia.id) await switchChain({ chainId: sepolia.id });
  }, [chainId, switchChain]);
}

// ---------------------------------------------------------------------------------------------
// Domain constants
// ---------------------------------------------------------------------------------------------

export const Phase = {
  None: 0,
  Lobby: 1,
  Night: 2,
  NightReveal: 3,
  Day: 4,
  DayReveal: 5,
  FinalReveal: 6,
  Ended: 7,
  Cancelled: 8,
} as const;

export const NO_SEAT = 255;
export const ABSTAIN = 254;

export const ROLES = [
  { id: 0, name: "Villager", team: "Village", glyph: "☼", blurb: "You hold no power but your vote. Read the table, find the Shades." },
  { id: 1, name: "Shade", team: "Shades", glyph: "☾", blurb: "Each night, mark a villager. By day, blend in. Your kin are shown below." },
  { id: 2, name: "Oracle", team: "Village", glyph: "◉", blurb: "Each night, look into one soul. Only you will learn if a Shade hides there." },
  { id: 3, name: "Warden", team: "Village", glyph: "⛨", blurb: "Each night, shield one villager. If the Shades come for them, they live." },
  {
    id: 4,
    name: "Jester",
    team: "Neutral",
    glyph: "♣",
    blurb: "You win if the village banishes you by day. Look guilty, but not too guilty. If the Shades take you at night, you lose.",
  },
];

/** "a Villager", "an Oracle". */
export const roleWithArticle = (role: number) => {
  const name = ROLES[role]?.name ?? "?";
  return `${/^[AEIOU]/.test(name) ? "an" : "a"} ${name}`;
};

/** CSS tone per role id. */
export const ROLE_TONE = ["bone", "wax", "frost", "moss", "gold"];

export const NIGHT_VERB: Record<number, { verb: string; cta: string; help: string }> = {
  0: { verb: "Keep vigil", cta: "Seal my vigil", help: "Villagers send a decoy so the chain cannot tell roles apart. Pick anyone." },
  1: { verb: "Mark a victim", cta: "Seal the mark", help: "The seat with most Shade marks falls at dawn (ties: lowest seat)." },
  2: { verb: "Inspect a soul", cta: "Seal my vision", help: "You alone will learn whether this seat is a Shade." },
  3: {
    verb: "Shield a villager",
    cta: "Seal my shield",
    help: "If the Shades mark this seat tonight, it survives. You may shield yourself, but never the same seat two nights in a row.",
  },
  4: { verb: "Keep vigil", cta: "Seal my vigil", help: "Like a villager, you send a decoy so nobody can tell you apart. Your work is done by day." },
};

export type GameView = {
  id: bigint;
  host: Address;
  phase: number;
  winner: number;
  maxPlayers: number;
  playerCount: number;
  shadeCount: number;
  aliveMask: number;
  actedMask: number;
  deadShades: number;
  lastVictim: number;
  lastBanished: number;
  winnerCount: number;
  round: number;
  nightSeconds: number;
  daySeconds: number;
  deadline: number;
  entryFee: bigint;
  token: Address;
  withJester: boolean;
  jesterWon: boolean;
};

export function parseGame(id: bigint, g: Record<string, unknown>): GameView {
  const n = (k: string) => Number(g[k]);
  return {
    id,
    host: g.host as Address,
    phase: n("phase"),
    winner: n("winner"),
    maxPlayers: n("maxPlayers"),
    playerCount: n("playerCount"),
    shadeCount: n("shadeCount"),
    aliveMask: n("aliveMask"),
    actedMask: n("actedMask"),
    deadShades: n("deadShades"),
    lastVictim: n("lastVictim"),
    lastBanished: n("lastBanished"),
    winnerCount: n("winnerCount"),
    round: n("round"),
    nightSeconds: n("nightSeconds"),
    daySeconds: n("daySeconds"),
    deadline: n("deadline"),
    entryFee: g.entryFee as bigint,
    token: g.token as Address,
    withJester: Boolean(g.withJester),
    jesterWon: Boolean(g.jesterWon),
  };
}

const popcount = (x: number) => {
  let c = 0;
  for (; x; x >>= 1) c += x & 1;
  return c;
};

export const isAlive = (g: GameView, seat: number) => (g.aliveMask & (1 << seat)) !== 0;
export const hasActed = (g: GameView, seat: number) => (g.actedMask & (1 << seat)) !== 0;
export const aliveSeats = (g: GameView) => [...Array(g.playerCount).keys()].filter((s) => isAlive(g, s));
export const shortAddr = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const formatVale = (v: bigint) => (Number(v) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });
const ZERO_HANDLE = ("0x" + "0".repeat(64)) as Hex;

// ---------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------

export function useGame(id: bigint | null) {
  const { address } = useAccount();
  const enabled = id !== null && Boolean(GAME);
  const res = useReadContracts({
    contracts: [
      { address: GAME, abi: GAME_ABI, functionName: "getGame", args: [id ?? 0n] },
      { address: GAME, abi: GAME_ABI, functionName: "getPlayers", args: [id ?? 0n] },
      { address: GAME, abi: GAME_ABI, functionName: "getRevealedRoles", args: [id ?? 0n] },
      { address: GAME, abi: GAME_ABI, functionName: "getPendingHandles", args: [id ?? 0n] },
      {
        address: GAME,
        abi: GAME_ABI,
        functionName: "seatOf",
        args: [id ?? 0n, address ?? "0x0000000000000000000000000000000000000000"],
      },
    ],
    allowFailure: false,
    // Keeps polling in a background tab, so phase alerts can fire while the player is elsewhere.
    query: { enabled, refetchInterval: 4000, refetchIntervalInBackground: true },
  });
  type Snapshot = [Record<string, unknown>, Address[], number[], Hex[], number];
  const fresh = res.data as unknown as Snapshot | undefined;
  // A load-balanced RPC can answer from a lagging node; never let the table step backwards.
  let data = fresh;
  if (fresh && id !== null) {
    const g = parseGame(id, fresh[0]);
    const progress = g.round * 10 + g.phase + g.playerCount / 100 + (16 - popcount(g.aliveMask)) / 1000;
    const key = `${GAME}:${id}:${address ?? ""}`;
    const prev = latestSnapshot.get(key);
    if (prev && progress < prev.progress) data = prev.data as Snapshot;
    else latestSnapshot.set(key, { progress, data: fresh });
  }
  const game = data && id !== null ? parseGame(id, data[0]) : undefined;
  const players = data?.[1] ?? [];
  const revealed = (data?.[2] ?? []).map(Number);
  const pending = data?.[3] ?? [];
  const seat = data && address ? Number(data[4]) : NO_SEAT;
  return { game, players, revealed, pending, mySeat: seat === NO_SEAT ? null : seat, refetch: res.refetch, isLoading: res.isLoading };
}

/** Newest game snapshot seen per table, so a lagging RPC node can never move the table backwards. */
const latestSnapshot = new Map<string, { progress: number; data: unknown }>();

/** `age`: seconds since the table was opened (from its GameCreated block; 0 when unknown). */
export type LobbyRow = GameView & { players: Address[]; age: number };

/** Block each table was opened in: read once per table, then kept in this browser. */
const createdBlock = new Map<string, bigint>();
const SECONDS_PER_BLOCK = 12;
const CREATED_KEY = `cv:created:${GAME}`;

try {
  const saved = JSON.parse(localStorage.getItem(CREATED_KEY) ?? "{}") as Record<string, string>;
  for (const [id, b] of Object.entries(saved)) createdBlock.set(id, BigInt(b));
} catch {
  /* storage unavailable */
}

function rememberCreated(entries: [string, bigint][]) {
  for (const [id, b] of entries) createdBlock.set(id, b);
  try {
    localStorage.setItem(CREATED_KEY, JSON.stringify(Object.fromEntries([...createdBlock].map(([id, b]) => [id, b.toString()]))));
  } catch {
    /* storage unavailable */
  }
}

export function useGames() {
  const client = usePublicClient();
  return useQuery({
    queryKey: ["games", GAME],
    enabled: Boolean(client && GAME),
    refetchInterval: 8000,
    queryFn: async (): Promise<LobbyRow[]> => {
      const count = Number(await client!.readContract({ address: GAME, abi: GAME_ABI, functionName: "gameCount" }));
      const ids = [...Array(Math.min(count, 24)).keys()].map((i) => BigInt(count - i));
      const rows = await Promise.all(
        ids.map(async (id) => {
          const [g, players] = await Promise.all([
            client!.readContract({ address: GAME, abi: GAME_ABI, functionName: "getGame", args: [id] }),
            client!.readContract({ address: GAME, abi: GAME_ABI, functionName: "getPlayers", args: [id] }),
          ]);
          return { ...parseGame(id, g as Record<string, unknown>), players: players as Address[], age: 0 };
        }),
      );
      // Table ages let the lobby leave out tables nobody ever started.
      try {
        if (ids.some((id) => !createdBlock.has(id.toString()))) {
          const logs = await client!.getContractEvents({ address: GAME, abi: GAME_ABI, eventName: "GameCreated", fromBlock: DEPLOY_BLOCK });
          rememberCreated((logs as unknown as { args: { gameId: bigint }; blockNumber: bigint }[]).map((l) => [l.args.gameId.toString(), l.blockNumber]));
        }
        const head = await client!.getBlockNumber();
        for (const r of rows) {
          const b = createdBlock.get(r.id.toString());
          if (b !== undefined && head > b) r.age = Number(head - b) * SECONDS_PER_BLOCK;
        }
      } catch {
        /* ages are a nicety; the list works without them */
      }
      return rows;
    },
  });
}

export type ChronicleEntry = {
  key: string;
  block: bigint;
  tx: Hex;
  kind: string;
  args: Record<string, unknown>;
};

const CHRONICLE_EVENTS = [
  "PlayerJoined",
  "RolesDealt",
  "PhaseChanged",
  "NightActionSubmitted",
  "DayVoteSubmitted",
  "PlayerDied",
  "NobodyDied",
  "GameEnded",
  "RolesAudited",
  "Said",
  "Claimed",
  "JesterWon",
  "NightLogVerified",
  "GameCancelled",
];

/** Every public event of a game, oldest first. */
export function useChronicle(id: bigint | null) {
  const client = usePublicClient();
  return useQuery({
    queryKey: ["chronicle", GAME, id?.toString()],
    enabled: Boolean(client && GAME && id !== null),
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    queryFn: async (): Promise<ChronicleEntry[]> => {
      // The table's first block is looked up once; after that each refresh reads only this table's range.
      let fromBlock = createdBlock.get(id!.toString());
      if (fromBlock === undefined) {
        const created = await client!.getContractEvents({
          address: GAME,
          abi: GAME_ABI,
          eventName: "GameCreated",
          args: { gameId: id },
          fromBlock: DEPLOY_BLOCK,
        });
        fromBlock = created[0]?.blockNumber ?? DEPLOY_BLOCK;
        if (created[0]) rememberCreated([[id!.toString(), fromBlock]]);
      }
      const logs = await client!.getContractEvents({ address: GAME, abi: GAME_ABI, args: { gameId: id }, fromBlock });
      return (logs as unknown as { eventName: string; args: Record<string, unknown>; blockNumber: bigint; transactionHash: Hex; logIndex: number }[])
        .filter((l) => CHRONICLE_EVENTS.includes(l.eventName))
        .map((l) => ({ key: `${l.transactionHash}-${l.logIndex}`, block: l.blockNumber, tx: l.transactionHash, kind: l.eventName, args: l.args }));
    },
  });
}

/** Sepolia time in seconds, ticking. Deadlines are block timestamps, so never the computer's own clock. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(chainNow);
  useEffect(() => {
    const t = setInterval(() => setNow(chainNow()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

// ---------------------------------------------------------------------------------------------
// Transactions with visible steps
// ---------------------------------------------------------------------------------------------

export type Step = "idle" | "switching" | "encrypting" | "decrypting" | "signing" | "mining" | "done" | "error";

export const STEP_LABEL: Record<Step, string> = {
  idle: "",
  switching: "Checking your wallet is on Sepolia…",
  encrypting: "Sealing your choice in your browser…",
  decrypting: "Fetching the KMS-signed verdict…",
  signing: "Confirm in your wallet…",
  mining: "Waiting for Sepolia…",
  done: "Done",
  error: "",
};

export function humanError(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = revert?.data?.errorName;
    const map: Record<string, string> = {
      AlreadyJoined: "You already have a seat at this table.",
      LobbyFull: "This table is full.",
      NotEnoughPlayers: "At least 5 players are needed to begin.",
      AlreadyActed: "You already acted this phase.",
      PhaseNotOver: "Not everyone has acted yet and time remains.",
      PhaseExpired: "Time ran out for this phase.",
      WrongPhase: "The phase changed. The table will refresh.",
      NotAlive: "The dead cannot act.",
      NotPlayer: "You are not seated at this table.",
      NotHost: "Only the host can do that.",
      FeeRequired: "This table has an entry fee.",
      FaucetCooldown: "The faucet refills hourly. Try again later.",
      NotWinner: "Only the winning side can claim.",
      AlreadyClaimed: "Already claimed.",
      InvalidKMSSignatures: "The verdict signature did not verify.",
      InvalidConfig: "Those table settings are not allowed.",
      NoFee: "This table has no entry fee.",
      UnknownToken: "This table takes a different token.",
      AlreadyVerified: "The night log is already verified.",
      BadCleartexts: "The decrypted values did not match. Try again.",
    };
    if (name && map[name]) return map[name];
    if (/User (rejected|denied)/i.test(e.message)) return "You declined in your wallet.";
    if (NO_GAS.test(e.message)) return NO_GAS_HELP;
    return e.shortMessage || e.message.split("\n")[0];
  }
  const msg = String((e as Error)?.message ?? e);
  if (/User (rejected|denied)/i.test(msg)) return "You declined in your wallet.";
  if (NO_GAS.test(msg)) return NO_GAS_HELP;
  return msg.split("\n")[0].slice(0, 180);
}

const NO_GAS = /insufficient funds|exceeds the balance|gas required exceeds/i;
const NO_GAS_HELP = "Your wallet needs a little Sepolia ETH for gas. Press “get some free” in the top bar, or use a public faucet.";

export function useGameTx() {
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const ensureSepolia = useEnsureSepolia();
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<Hex | null>(null);

  const send = useCallback(
    async (functionName: string, args: unknown[], prepare?: () => Promise<unknown[]>, target: "game" | "token" = "game") => {
      setError(null);
      try {
        setStep("switching");
        await ensureSepolia();
        let finalArgs = args;
        if (prepare) finalArgs = await prepare();
        setStep("signing");
        const hash = await writeContractAsync({
          address: target === "game" ? GAME : TOKEN,
          abi: target === "game" ? GAME_ABI : TOKEN_ABI,
          functionName,
          args: finalArgs,
          chainId: sepolia.id,
        } as Parameters<typeof writeContractAsync>[0]);
        setLastTx(hash);
        setStep("mining");
        const receipt = await client!.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("Transaction reverted");
        setStep("done");
        return hash;
      } catch (e) {
        setStep("error");
        setError(humanError(e));
        return null;
      }
    },
    [client, writeContractAsync, ensureSepolia],
  );

  return { send, step, setStep, error, lastTx, busy: !["idle", "done", "error"].includes(step) };
}

// ---------------------------------------------------------------------------------------------
// FHE helpers (encrypt in the browser, user-decrypt with a permit, public-decrypt verdicts)
// ---------------------------------------------------------------------------------------------

export function useFhe() {
  const sdk = useZamaSDK();
  const { address } = useAccount();
  const ensureSepolia = useEnsureSepolia();

  const encryptSeat = useCallback(
    async (seat: number) => {
      const r = await sdk.encrypt({
        values: [{ type: "euint8", value: BigInt(seat) }],
        contractAddress: GAME,
        userAddress: address!,
      });
      return [r.encryptedValues[0], r.inputProof] as const;
    },
    [sdk, address],
  );

  const encryptFee = useCallback(
    async (amount: bigint) => {
      const r = await sdk.encrypt({
        values: [{ type: "euint64", value: amount }],
        contractAddress: TOKEN,
        userAddress: address!,
      });
      return [r.encryptedValues[0], r.inputProof] as const;
    },
    [sdk, address],
  );

  const userDecrypt = useCallback(
    async (contract: Address, handles: Hex[]) => {
      const live = handles.filter((h) => h && h !== ZERO_HANDLE);
      if (!live.length) return {} as Record<Hex, unknown>;
      await ensureSepolia(); // the decryption permit is an EIP-712 signature bound to Sepolia
      if (!(await sdk.permits.hasPermit([contract]))) await sdk.permits.grantPermit([contract]);
      return sdk.decryption.decryptValues(live.map((h) => ({ encryptedValue: h, contractAddress: contract })));
    },
    [sdk, ensureSepolia],
  );

  // Freshly computed handles need a few seconds before the KMS can decrypt them, so retry with backoff.
  /**
   * Public decryption of a verdict. A healthy relayer answers in ~4s, so each attempt gets 20s.
   * A long-lived SDK instance was seen to hang on this call, so retries use a fresh instance.
   */
  const publicDecrypt = useCallback(
    async (handles: Hex[], onAttempt?: (attempt: number) => void, attempts = 5) => {
      let client: ZamaSDK = sdk;
      let fresh: ZamaSDK | null = null;
      try {
        for (let i = 1; ; i++) {
          onAttempt?.(i);
          try {
            return await Promise.race([
              client.decryption.decryptPublicValues(handles),
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The verdict took too long.")), 20_000)),
            ]);
          } catch (e) {
            if (i >= attempts) throw e;
            fresh?.dispose();
            fresh = new ZamaSDK(zamaConfig);
            client = fresh;
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      } finally {
        fresh?.dispose();
      }
    },
    [sdk],
  );

  return { sdk, encryptSeat, encryptFee, userDecrypt, publicDecrypt };
}

export const joinData = (gameId: bigint) => encodeAbiParameters([{ type: "uint256" }], [gameId]);

// ---------------------------------------------------------------------------------------------
// Warden memory: the Warden's own browser remembers whom it shielded, so the seat shielded
// last night can be blocked in the UI (the contract silently ignores a repeated shield).
// ---------------------------------------------------------------------------------------------

const guardKey = (gameId: bigint, address: string | undefined, round: number) => `cv:guard:${GAME}:${gameId}:${address}:${round}`;

export function readGuard(gameId: bigint, address: string | undefined, round: number): number | null {
  try {
    const v = localStorage.getItem(guardKey(gameId, address, round));
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}

/** Stores the shield that actually took effect tonight (a repeat of last night counts as none). */
export function writeGuard(gameId: bigint, address: string | undefined, round: number, target: number) {
  const blocked = readGuard(gameId, address, round - 1);
  const effective = blocked !== null && blocked === target ? NO_SEAT : target;
  try {
    localStorage.setItem(guardKey(gameId, address, round), String(effective));
  } catch {
    /* storage unavailable */
  }
}
