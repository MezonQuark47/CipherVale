import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { sepolia as sepoliaFhe } from "@zama-fhe/sdk/chains";
import { node } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/viem";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { GAME, RPC_URL, TOKEN, gameAbi, mnemonic, tokenAbi } from "./config.js";

export const publicClient: PublicClient = createPublicClient({ chain: sepolia, transport: http(RPC_URL) });

const ZERO = ("0x" + "0".repeat(64)) as Hex;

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
  };
}

/** One bot = one wallet + one Zama SDK instance. It can only decrypt what the contract allowed for its address. */
export class BotWallet {
  readonly account;
  readonly wallet: WalletClient;
  readonly sdk: ZamaSDK;
  private permitted = false;

  constructor(
    readonly index: number,
    readonly label: string,
  ) {
    this.account = mnemonicToAccount(mnemonic(), { addressIndex: index });
    this.wallet = createWalletClient({ account: this.account, chain: sepolia, transport: http(RPC_URL) });
    const config = createConfig({
      chains: [sepoliaFhe],
      publicClient,
      walletClient: this.wallet,
      relayers: { [sepoliaFhe.id]: node() },
      storage: memoryStorage,
    });
    this.sdk = new ZamaSDK(config);
  }

  get address(): Address {
    return this.account.address;
  }

  async write(address: Address, abi: typeof gameAbi, functionName: string, args: unknown[]) {
    const hash = await this.wallet.writeContract({
      address,
      abi,
      functionName,
      args,
      account: this.account,
      chain: sepolia,
    } as Parameters<WalletClient["writeContract"]>[0]);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted (${hash})`);
    return receipt;
  }

  game(functionName: string, args: unknown[]) {
    return this.write(GAME, gameAbi, functionName, args);
  }

  async encryptSeat(seat: number) {
    const { encryptedValues, inputProof } = await this.sdk.encrypt({
      values: [{ type: "euint8", value: BigInt(seat) }],
      contractAddress: GAME,
      userAddress: this.address,
    });
    return { handle: encryptedValues[0], inputProof };
  }

  /** User decryption of handles this wallet is allowed to read (role, Shade mask, Oracle insight). */
  async decrypt(handles: Hex[]): Promise<Record<string, unknown>> {
    const live = handles.filter((h) => h && h !== ZERO);
    if (!live.length) return {};
    if (!this.permitted) {
      await this.sdk.permits.grantPermit([GAME]);
      this.permitted = true;
    }
    return this.sdk.decryption.decryptValues(live.map((h) => ({ encryptedValue: h, contractAddress: GAME })));
  }

  /** Public decryption, retried while the coprocessor is still computing freshly produced handles. */
  async publicDecrypt(handles: Hex[], attempts = 8) {
    for (let i = 1; ; i++) {
      try {
        // A relayer request can hang without an answer; give each attempt a hard deadline.
        return await Promise.race([
          this.sdk.decryption.decryptPublicValues(handles),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("public decryption timed out")), 45_000)),
        ]);
      } catch (e) {
        if (i >= attempts) throw e;
        await new Promise((r) => setTimeout(r, 4000 * i));
      }
    }
  }

  async faucet() {
    await this.write(TOKEN, tokenAbi, "faucet", []);
  }

  /** Join a paid game by sending the exact fee with ERC-7984 transfer-and-call. */
  async payJoin(gameId: bigint, fee: bigint) {
    const { encryptedValues, inputProof } = await this.sdk.encrypt({
      values: [{ type: "euint64", value: fee }],
      contractAddress: TOKEN,
      userAddress: this.address,
    });
    const data = encodeAbiParameters([{ type: "uint256" }], [gameId]);
    await this.write(TOKEN, tokenAbi, "confidentialTransferAndCall", [GAME, encryptedValues[0], inputProof, data]);
  }
}
