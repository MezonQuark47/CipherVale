// Lightweight chain access (no FHE SDK): safe to import from the HTTP server's main thread.
import { createPublicClient, http, type Address, type PublicClient } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { GAME, RPC_URL, gameAbi, mnemonic } from "./config.js";

export const publicClient: PublicClient = createPublicClient({ chain: sepolia, transport: http(RPC_URL) });

export type GameView = {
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
  deadline: bigint;
  entryFee: bigint;
  token: Address;
  withJester: boolean;
  jesterWon: boolean;
};

export async function readGame(gameId: bigint): Promise<GameView> {
  const g = (await publicClient.readContract({
    address: GAME,
    abi: gameAbi,
    functionName: "getGame",
    args: [gameId],
  })) as Record<string, unknown>;
  const n = (k: string) => Number(g[k]);
  return {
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
    deadline: g.deadline as bigint,
    entryFee: g.entryFee as bigint,
    token: g.token as Address,
    withJester: Boolean(g.withJester),
    jesterWon: Boolean(g.jesterWon),
  };
}

/** Address of bot wallet #index (HD path index), without loading any FHE code. */
export const botAddress = (index: number): Address => mnemonicToAccount(mnemonic(), { addressIndex: index }).address;
