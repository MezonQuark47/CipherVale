import { useState } from "react";
import { parseEventLogs, parseUnits } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { GAME_ABI, IS_DEPLOYED, TOKEN } from "../config";
import { Phase, formatVale, shortAddr, useGameTx, useGames, type LobbyRow } from "../lib/game";
import { DemoVillage } from "./scene/Demo";

const PHASE_LABEL: Record<number, string> = {
  [Phase.Lobby]: "Gathering",
  [Phase.Night]: "Night",
  [Phase.NightReveal]: "Dawn",
  [Phase.Day]: "Day",
  [Phase.DayReveal]: "Verdict",
  [Phase.FinalReveal]: "Unmasking",
  [Phase.Ended]: "Ended",
  [Phase.Cancelled]: "Cancelled",
};

export function Landing({ open }: { open: (id: bigint) => void }) {
  return (
    <main className="landing">
      <section className="hero">
        <div className="hero-copy rise">
          <p className="eyebrow">A hidden-role game sealed onchain</p>
          <h1 className="title">
            Nobody knows
            <br />
            who the Shades are.
          </h1>
          <p className="lede">
            Not the host. Not a server. Not even us. In Ciphervale every role, every night action and every ballot is
            encrypted onchain with fully homomorphic encryption. The contract runs the village in the dark and only ever
            opens the verdict.
          </p>
          <div className="hero-cta">
            <a className="btn btn-ember" href="#tables">
              Find a table
            </a>
            <a className="btn btn-ghost" href="#how">
              How the valley keeps its secrets
            </a>
          </div>
        </div>
        <div className="hero-scene rise" style={{ animationDelay: "180ms" }}>
          <DemoVillage />
          <p className="hero-seal-caption">
            Every lantern that lights up is a sealed action.
            <br />
            Nobody can see what it was.
          </p>
        </div>
      </section>

      <section id="how" className="how">
        <h2 className="section-title">How the valley keeps its secrets</h2>
        <div className="how-grid">
          {[
            ["I", "Sealed roles", "Roles are dealt inside the contract from FHE randomness. Each player can decrypt only their own. Shades alone learn who their kin are."],
            ["II", "Sealed nights", "Every living player sends one encrypted target each night. Villagers send decoys, so the chain cannot tell a Shade from a farmer."],
            ["III", "Secret ballots", "By day the village talks in the open and votes in secret. The tally is counted encrypted; nobody sees who voted for whom."],
            ["IV", "Verified verdicts", "Only the outcome — who fell, and their role — is ever decrypted. The KMS signature is checked onchain. At the end every role is unsealed and audited."],
          ].map(([n, h, p], i) => (
            <article key={n} className="how-card rise" style={{ animationDelay: `${120 * i}ms` }}>
              <span className="numeral">{n}</span>
              <h3>{h}</h3>
              <p>{p}</p>
            </article>
          ))}
        </div>
        <div className="roles-strip">
          <RoleChip glyph="☾" name="Shade" text="marks a victim each night" tone="wax" />
          <RoleChip glyph="◉" name="Oracle" text="sees if a soul is a Shade" tone="frost" />
          <RoleChip glyph="⛨" name="Warden" text="shields one villager" tone="moss" />
          <RoleChip glyph="☼" name="Villager" text="votes, argues, survives" tone="bone" />
          <RoleChip glyph="♣" name="Jester" text="(optional) wins if the village banishes them" tone="gold" />
        </div>
      </section>

      <section id="tables" className="tables">
        <div className="tables-head">
          <h2 className="section-title">Tables</h2>
          <p className="dim">5–8 players. Bring friends, or fill empty seats with bot players.</p>
        </div>
        {IS_DEPLOYED ? (
          <div className="tables-grid">
            <TableList open={open} />
            <CreateTable open={open} />
          </div>
        ) : (
          <p className="notice">Contracts are not deployed yet.</p>
        )}
      </section>
    </main>
  );
}

function RoleChip({ glyph, name, text, tone }: { glyph: string; name: string; text: string; tone: string }) {
  return (
    <div className={`role-chip tone-${tone}`}>
      <span className="role-chip-glyph">{glyph}</span>
      <span>
        <b>{name}</b> {text}
      </span>
    </div>
  );
}

function TableList({ open }: { open: (id: bigint) => void }) {
  const { data, isLoading } = useGames();
  const { address } = useAccount();
  if (isLoading) return <div className="table-list skeleton">Reading the valley…</div>;
  const rows = (data ?? []).filter((g) => g.phase !== Phase.Cancelled);
  if (!rows.length) return <div className="table-list empty">No tables yet. Open the first one.</div>;
  return (
    <div className="table-list">
      {rows.map((g) => (
        <TableRow key={g.id.toString()} g={g} mine={g.players.some((p) => p.toLowerCase() === address?.toLowerCase())} open={open} />
      ))}
    </div>
  );
}

function TableRow({ g, mine, open }: { g: LobbyRow; mine: boolean; open: (id: bigint) => void }) {
  const live = g.phase === Phase.Lobby;
  return (
    <button className={`table-row ${live ? "is-open" : ""}`} onClick={() => open(g.id)}>
      <span className="table-id">#{g.id.toString()}</span>
      <span className="table-phase">{PHASE_LABEL[g.phase]}</span>
      <span className="table-seats">
        {[...Array(g.maxPlayers).keys()].map((i) => (
          <i key={i} className={i < g.playerCount ? "on" : ""} />
        ))}
      </span>
      <span className="table-fee">
        {g.entryFee > 0n ? `${formatVale(g.entryFee)} VALE` : "free"}
        {g.withJester && <span className="tag jester">jester</span>}
      </span>
      <span className="table-host dim">host {shortAddr(g.host)}</span>
      {mine && <span className="tag">your seat</span>}
    </button>
  );
}

function CreateTable({ open }: { open: (id: bigint) => void }) {
  const { isConnected } = useAccount();
  const client = usePublicClient();
  const tx = useGameTx();
  const [max, setMax] = useState(8);
  const [night, setNight] = useState(90);
  const [day, setDay] = useState(150);
  const [fee, setFee] = useState("");
  const [jester, setJester] = useState(false);

  async function create() {
    const amount = fee ? parseUnits(fee, 6) : 0n;
    const hash = await tx.send("createGame", [max, night, day, amount ? TOKEN : "0x0000000000000000000000000000000000000000", amount, jester]);
    if (hash) {
      // Take the id from the receipt; a load-balanced RPC may still serve stale state right after mining.
      const receipt = await client!.getTransactionReceipt({ hash });
      const [created] = parseEventLogs({ abi: GAME_ABI, logs: receipt.logs, eventName: "GameCreated" }) as unknown as {
        args: { gameId: bigint };
      }[];
      open(created.args.gameId);
    }
  }

  return (
    <div className="create card">
      <h3>Open a table</h3>
      <label>
        Seats
        <select value={max} onChange={(e) => setMax(Number(e.target.value))}>
          {[5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n} players {n >= 7 ? "· 2 Shades" : "· 1 Shade"}
            </option>
          ))}
        </select>
      </label>
      <div className="row2">
        <label>
          Night
          <select value={night} onChange={(e) => setNight(Number(e.target.value))}>
            {[60, 90, 120, 180].map((s) => (
              <option key={s} value={s}>
                {s}s
              </option>
            ))}
          </select>
        </label>
        <label>
          Day
          <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {[90, 150, 240, 360].map((s) => (
              <option key={s} value={s}>
                {s}s
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={jester} onChange={(e) => setJester(e.target.checked)} />
        <span>
          Include a <b className="tone-gold">Jester</b>
          <span className="dim"> — a neutral player who wins if the village banishes them by day. The game then goes on.</span>
        </span>
      </label>
      <label>
        Entry fee <span className="dim">(optional, confidential VALE)</span>
        <input inputMode="decimal" placeholder="0 — free table" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ""))} />
      </label>
      <p className="fine">
        With a fee, players join by sending VALE as an encrypted ERC-7984 transfer. Winners split the encrypted pot.
      </p>
      <button className="btn btn-ember wide" disabled={!isConnected || tx.busy} onClick={create}>
        {!isConnected ? "Connect a wallet first" : tx.busy ? "Opening…" : "Open the table"}
      </button>
      {tx.error && <p className="error">{tx.error}</p>}
    </div>
  );
}
