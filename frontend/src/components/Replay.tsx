import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { useReadContract, usePublicClient } from "wagmi";
import { EXPLORER, GAME, GAME_ABI } from "../config";
import { NO_SEAT, ROLES, ROLE_TONE, STEP_LABEL, roleWithArticle, shortAddr, useFhe, useGameTx, type ChronicleEntry, type GameView } from "../lib/game";
import { RoleEmblem } from "./scene/Avatar";

type Entry = { round: number; seat: number; target: number };

const VERB: Record<number, string> = { 0: "kept vigil over", 1: "marked", 2: "inspected", 3: "shielded", 4: "kept vigil over" };

/**
 * End-of-game replay: every encrypted night action becomes publicly decryptable when the game ends.
 * We decrypt them through the relayer (no wallet needed) and anyone can record the log onchain,
 * where the contract checks the KMS signatures.
 */
export function NightReplay(props: {
  game: GameView;
  players: Address[];
  revealed: number[];
  chronicle: ChronicleEntry[];
  nameOf: (a?: string) => string | undefined;
}) {
  const { game, players, revealed, chronicle, nameOf } = props;
  const client = usePublicClient();
  const { publicDecrypt } = useFhe();
  const tx = useGameTx();
  const verified = useReadContract({
    address: GAME,
    abi: GAME_ABI,
    functionName: "nightLogVerified",
    args: [game.id],
    query: { refetchInterval: 8000 },
  });

  const log = useQuery({
    queryKey: ["nightlog", GAME, game.id.toString()],
    enabled: Boolean(client),
    staleTime: Infinity,
    retry: 3,
    queryFn: async () => {
      const [keys, handles] = (await client!.readContract({
        address: GAME,
        abi: GAME_ABI,
        functionName: "getNightLog",
        args: [game.id],
      })) as [number[], Hex[]];
      // Nobody acted at night: the log is empty and is recorded as such.
      if (!keys.length) return { entries: [] as Entry[], cleartexts: "0x" as Hex, proof: "0x" as Hex };
      if (!handles.length) throw new Error("The night log opens when the game ends.");
      const r = await publicDecrypt(handles);
      const entries: Entry[] = keys.map((k, i) => ({
        round: Number(k) >> 8,
        seat: Number(k) & 0xff,
        target: Number(r.clearValues[handles[i]] as bigint),
      }));
      return { entries, cleartexts: r.abiEncodedClearValues, proof: r.decryptionProof };
    },
  });

  const name = (s: number) => (s === NO_SEAT || s >= players.length ? "nobody" : `${nameOf(players[s]) ?? `seat ${s + 1}`}`);
  const deaths = new Map<number, { seat: number; role: number }>();
  for (const e of chronicle) {
    if (e.kind === "PlayerDied" && e.args.atNight) deaths.set(Number(e.args.round), { seat: Number(e.args.seat), role: Number(e.args.role) });
  }
  const verifyTx = chronicle.find((e) => e.kind === "NightLogVerified");
  const rounds = [...new Set((log.data?.entries ?? []).map((e) => e.round))].sort((a, b) => a - b);

  return (
    <section className="replay">
      <div className="replay-head">
        <h2 className="section-title">What happened in the dark</h2>
        {verified.data ? (
          <span className="verified-pill">
            ✓ night log verified onchain
            {verifyTx && (
              <a href={`${EXPLORER}/tx/${verifyTx.tx}`} target="_blank" rel="noreferrer">
                ↗
              </a>
            )}
          </span>
        ) : (
          log.data && (
            <button
              className="btn btn-ghost"
              disabled={tx.busy}
              onClick={() => tx.send("verifyNightLog", [game.id, log.data!.cleartexts, log.data!.proof])}
            >
              {tx.busy ? STEP_LABEL[tx.step] : "Record this log onchain"}
            </button>
          )
        )}
      </div>
      <p className="dim">
        During the game every night action was sealed. Now that it is over, the contract has opened them all, and the
        KMS signature proves each one.
      </p>
      {log.isLoading && <p className="status"><span className="spinner" /> Opening the night log…</p>}
      {log.data && log.data.entries.length === 0 && <p className="dim">Nobody sealed a night action in this game, so the log is empty.</p>}
      {log.error && <p className="dim">{(log.error as Error).message}</p>}
      {tx.error && <p className="error">{tx.error}</p>}
      <div className="replay-nights">
        {rounds.map((round) => {
          const acts = (log.data?.entries ?? []).filter((e) => e.round === round);
          const death = deaths.get(round);
          return (
            <article key={round} className="replay-night">
              <h3>Night {round}</h3>
              <ul>
                {acts.map((a) => {
                  const role = revealed[a.seat];
                  const known = role !== undefined && role !== NO_SEAT;
                  const decoy = role === 0 || role === 4;
                  return (
                    <li key={a.seat} className={decoy ? "is-decoy" : ""}>
                      <span className={`replay-actor tone-${known ? ROLE_TONE[role] : "bone"}`}>
                        {known && <RoleEmblem role={role} size={18} />} {name(a.seat)}
                        <em>{known ? ROLES[role].name : ""}</em>
                      </span>
                      <span className="replay-verb">{known ? VERB[role] : "chose"}</span>
                      <span className="replay-target">{name(a.target)}</span>
                      {decoy && <span className="dim replay-note">decoy</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="replay-outcome">
                {death ? (
                  <>
                    Dawn: <b>{name(death.seat)}</b> fell — {roleWithArticle(death.role)}.
                  </>
                ) : (
                  "Dawn: nobody fell."
                )}
              </p>
            </article>
          );
        })}
      </div>
      {players.length > 0 && <p className="fine">Addresses: {players.map((p, i) => `${i + 1}=${shortAddr(p)}`).join(" · ")}</p>}
    </section>
  );
}
