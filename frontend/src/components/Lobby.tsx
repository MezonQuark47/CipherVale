import { useEffect, useState } from "react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { parseEventLogs, parseUnits } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { GAME_ABI, TOKEN } from "../config";
import { BOT_SERVICE } from "../lib/bots";
import { Phase, STEP_LABEL, formatVale, shortAddr, useGameTx, useGames, type LobbyRow } from "../lib/game";
import { PHASE_LABEL, filterTables, type TableFilter } from "../lib/lobby";
import { QUICK, useQuickPlay } from "../lib/quickplay";

// ---------------------------------------------------------------------------------------------
// Tables (live from Sepolia)
// ---------------------------------------------------------------------------------------------

const EMPTY: Record<TableFilter, string> = {
  open: "No open tables right now. Light one, or press Play now and bots take the empty seats.",
  live: "No game is being played right now. Press Play now to start one with bots.",
  ended: "No game has ended yet.",
  all: "No tables yet. Press Play now to light the first one.",
};

export function TableList({ open, limit, filter = "all" }: { open: (id: bigint) => void; limit?: number; filter?: TableFilter }) {
  const { data, isLoading } = useGames();
  const { address } = useAccount();
  const rows = filterTables(data ?? [], filter);
  // The list changes the page height; let the pinned sections re-measure.
  useEffect(() => {
    ScrollTrigger.refresh();
  }, [rows.length]);
  if (isLoading) return <p className="ll-empty">Reading the valley…</p>;
  if (!rows.length) return <p className="ll-empty">{EMPTY[filter]}</p>;
  return (
    <div>
      {rows.slice(0, limit ?? rows.length).map((g) => (
        <TableRow key={g.id.toString()} g={g} mine={g.players.some((p) => p.toLowerCase() === address?.toLowerCase())} open={open} />
      ))}
    </div>
  );
}

function TableRow({ g, mine, open }: { g: LobbyRow; mine: boolean; open: (id: bigint) => void }) {
  const openSeat = g.phase === Phase.Lobby;
  return (
    <button className="ll-trow" onClick={() => open(g.id)} title={`host ${shortAddr(g.host)}`}>
      <span className="no">№ {g.id.toString()}</span>
      <span className="ll-flames">
        {[...Array(g.maxPlayers).keys()].map((i) => (
          <i key={i} className={i < g.playerCount ? "on" : ""} style={{ transitionDelay: `${i * 70}ms` }} />
        ))}
      </span>
      <span className={`st ${openSeat ? "open" : ""}`}>
        {PHASE_LABEL[g.phase]}
        {g.withJester && <span className="tag">jester</span>}
      </span>
      <span>{g.entryFee > 0n ? `${formatVale(g.entryFee)} VALE` : "free"}</span>
      <span className="go">{mine ? "Your seat →" : openSeat ? "Take a seat →" : "Watch →"}</span>
    </button>
  );
}

/** One click to a game: opens a free five-seat table that four browser bots will fill. */
export function PlayNow({ open, className = "ll-fire", note = true }: { open: (id: bigint) => void; className?: string; note?: boolean }) {
  const q = useQuickPlay(open);
  const label = !q.isConnected
    ? "Play now · connect a wallet"
    : q.gasStep
      ? "Getting you some test ETH…"
      : q.tx.busy
        ? STEP_LABEL[q.tx.step] || "Lighting a table…"
        : `Play now · ${QUICK.bots} bots join you`;
  return (
    <div className="ll-playnow">
      <button className={className} disabled={q.busy || !BOT_SERVICE} onClick={() => void q.start()}>
        {label}
      </button>
      {q.tx.error && <p className="error">{q.tx.error}</p>}
      {note && !q.tx.error && (
        <p className="fine">
          {BOT_SERVICE
            ? "A free table for five. Bots sit down in about a minute; you sign twice: open, then begin."
            : "Bots need the bot service, which is not configured on this site."}
        </p>
      )}
    </div>
  );
}

export function CreateTable({ open }: { open: (id: bigint) => void }) {
  const { isConnected } = useAccount();
  const client = usePublicClient();
  const tx = useGameTx();
  const [max, setMax] = useState(7);
  const [times, setTimes] = useState<[number, number]>([90, 150]);
  const [fee, setFee] = useState("");
  const [jester, setJester] = useState(false);

  async function create() {
    const amount = fee ? parseUnits(fee, 6) : 0n;
    const hash = await tx.send("createGame", [max, times[0], times[1], amount ? TOKEN : "0x0000000000000000000000000000000000000000", amount, jester]);
    if (hash) {
      // Take the id from the receipt; a load-balanced RPC may still serve stale state right after mining.
      const receipt = await client!.getTransactionReceipt({ hash });
      const [created] = parseEventLogs({ abi: GAME_ABI, logs: receipt.logs, eventName: "GameCreated" }) as unknown as { args: { gameId: bigint } }[];
      open(created.args.gameId);
    }
  }

  return (
    <div className="ll-open">
      <h3>Open a table</h3>
      <div className="ll-field">
        <span className="lbl">Souls · {max >= 7 ? "2 Shades" : "1 Shade"}</span>
        <div className="ll-seg">
          {[5, 6, 7, 8].map((n) => (
            <button key={n} className={max === n ? "on" : ""} onClick={() => setMax(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="ll-field">
        <span className="lbl">Night · Day (seconds)</span>
        <div className="ll-seg">
          {([[60, 90], [90, 150], [120, 240], [180, 360]] as [number, number][]).map((t) => (
            <button key={t[0]} className={times[0] === t[0] ? "on" : ""} onClick={() => setTimes(t)}>
              {t[0]} · {t[1]}
            </button>
          ))}
        </div>
      </div>
      <div className="ll-field">
        <label htmlFor="ll-fee">Entry fee (confidential VALE)</label>
        <input id="ll-fee" inputMode="decimal" placeholder="0 — free table" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ""))} />
      </div>
      <div className="ll-field">
        <button className={`ll-toggle ${jester ? "on" : ""}`} onClick={() => setJester(!jester)} aria-pressed={jester}>
          <i />
          <span>
            Invite a <b>Jester</b>, who wins only if the village banishes them. The game then goes on.
          </span>
        </button>
      </div>
      <button className="ll-fire" style={{ width: "100%", marginTop: 8 }} disabled={tx.busy} onClick={() => (isConnected ? create() : dispatchEvent(new Event("ll:connect")))}>
        {!isConnected ? "Connect a wallet to open a table" : tx.busy ? "Lighting…" : "Light the table"}
      </button>
      {tx.error && <p className="error">{tx.error}</p>}
      <p className="fine" style={{ marginTop: 14 }}>
        With a fee, players join with an encrypted ERC-7984 transfer. Winners split the encrypted pot.
      </p>
    </div>
  );
}
