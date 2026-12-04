import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { usePublicClient } from "wagmi";
import { GAME, GAME_ABI } from "../config";
import { Phase, type GameView } from "./game";

const short = (h?: string) => (h ? `${h.slice(0, 6)}…${h.slice(-4)}` : "—");

/** Ask the landing page (which owns the smooth scroller) to scroll to a chapter. */
export const scrollToChapter = (selector: string) => window.dispatchEvent(new CustomEvent("ll:scroll", { detail: selector }));

/** X-ray: the ciphertext handle the chain stores for each seat's role (addresses before the deal). */
export function useRoleHandles(game: GameView | undefined, players: Address[]): Record<number, string> {
  const client = usePublicClient();
  const dealt = Boolean(game && game.phase >= Phase.Night && game.phase !== Phase.Cancelled);
  const q = useQuery({
    queryKey: ["roleHandles", GAME, game?.id.toString(), game?.playerCount],
    enabled: Boolean(client && game && dealt),
    staleTime: Infinity,
    queryFn: async () => {
      const out: Record<number, string> = {};
      await Promise.all(
        [...Array(game!.playerCount).keys()].map(async (s) => {
          const h = (await client!.readContract({ address: GAME, abi: GAME_ABI, functionName: "roleHandle", args: [game!.id, s] })) as Hex;
          out[s] = short(h);
        }),
      );
      return out;
    },
  });
  if (q.data) return q.data;
  return Object.fromEntries(players.map((p, s) => [s, short(p)]));
}

