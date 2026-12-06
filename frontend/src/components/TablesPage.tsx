import { useState } from "react";
import { useAccount } from "wagmi";
import { IS_DEPLOYED } from "../config";
import { useGames } from "../lib/game";
import { filterTables, type TableFilter } from "../lib/lobby";
import { CreateTable, PlayNow, TableList } from "./Lobby";

const TABS: [TableFilter, string][] = [
  ["open", "Open seats"],
  ["live", "In play"],
  ["ended", "Ended"],
  ["all", "All"],
];

/** The lobby: every table on Sepolia, a way to open one, and what to expect when you sit down. */
export function TablesPage({ open }: { open: (id: bigint) => void }) {
  const { data } = useGames();
  const { isConnected } = useAccount();
  const [tab, setTab] = useState<TableFilter>("open");
  const rows = data ?? [];

  return (
    <main className="ll-lobby">
      <header className="ll-lobby-head">
        <div className="kicker">The lobby</div>
        <h1>
          Choose a fire,
          <br />
          <em>or light your own.</em>
        </h1>
        <ol className="ll-steps3">
          <li className={isConnected ? "done" : ""}>
            <b>1</b> Connect a wallet on Sepolia
          </li>
          <li>
            <b>2</b> Take a seat — or press <em>Play now</em> and bots fill the table
          </li>
          <li>
            <b>3</b> The host begins: roles are dealt in the dark
          </li>
        </ol>
      </header>

      {IS_DEPLOYED ? (
        <section className="ll-lobby-grid">
          <div>
            <div className="ll-tabs" role="tablist">
              {TABS.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {label} <span>{filterTables(rows, k).length}</span>
                </button>
              ))}
            </div>
            <TableList open={open} filter={tab} />
          </div>
          <aside className="ll-lobby-side">
            <div className="ll-note ll-quick">
              <h4>Playing alone?</h4>
              <p>
                One click opens a table for five and seats four bots. Bots are throwaway wallets that run in your tab and only ever see
                their own role. You begin the game once they are seated.
              </p>
              <PlayNow open={open} className="ll-fire wide" note={false} />
            </div>
            <CreateTable open={open} />
          </aside>
        </section>
      ) : (
        <p className="ll-empty">Contracts are not deployed yet.</p>
      )}
    </main>
  );
}
