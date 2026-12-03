import { useEffect, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { HowToPlay } from "./components/HowToPlay";
import { Landing } from "./components/Landing";
import { Table } from "./components/Table";
import { WalletButton } from "./components/Wallet";
import { DISCLAIMER, EXPLORER, GAME } from "./config";
import { sound, useSoundEnabled } from "./lib/sound";

function firstVisit(): boolean {
  try {
    if (localStorage.getItem("cv:howto")) return false;
    localStorage.setItem("cv:howto", "1");
    return true;
  } catch {
    return false;
  }
}

function readRoute(): bigint | null {
  const m = /^#\/table\/(\d+)/.exec(window.location.hash);
  return m ? BigInt(m[1]) : null;
}

export default function App() {
  const [tableId, setTableId] = useState<bigint | null>(readRoute);
  const [howto, setHowto] = useState(firstVisit);
  const soundOn = useSoundEnabled();

  useEffect(() => {
    const onHash = () => setTableId(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const open = (id: bigint) => {
    window.location.hash = `#/table/${id}`;
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="app">
      <div className="atmosphere" aria-hidden="true">
        <div className="glow" />
        <svg className="valley" viewBox="0 0 1440 260" preserveAspectRatio="none">
          <path d="M0 200 L120 140 L210 175 L330 90 L450 160 L560 120 L700 185 L820 110 L960 170 L1080 95 L1210 160 L1320 130 L1440 170 L1440 260 L0 260Z" fill="#0f121b" />
          <path d="M0 230 L160 190 L300 215 L470 170 L620 222 L790 180 L940 220 L1120 185 L1290 215 L1440 195 L1440 260 L0 260Z" fill="#090b11" />
        </svg>
        <div className="grain" />
      </div>

      <header className="topbar">
        <a className="wordmark" href="#/">
          <span className="wordmark-moon">☾</span> Ciphervale
        </a>
        <nav className="nav">
          <a href="#/" onClick={() => setTableId(null)}>
            Tables
          </a>
          <button className="nav-link" onClick={() => setHowto(true)}>
            How to play
          </button>
        </nav>
        <button
          className={`sound-toggle ${soundOn ? "on" : ""}`}
          onClick={() => sound.toggle()}
          title={soundOn ? "Mute the valley" : "Play ambient sound"}
          aria-pressed={soundOn}
        >
          {soundOn ? "♪ sound on" : "♪ sound off"}
        </button>
        <WalletButton />
      </header>

      <ErrorBoundary label={tableId === null ? "the landing page" : "this table"} key={String(tableId)}>
        {tableId === null ? <Landing open={open} /> : <Table id={tableId} back={() => (window.location.hash = "#/")} />}
      </ErrorBoundary>

      {howto && <HowToPlay onClose={() => setHowto(false)} />}

      <footer className="footer">
        <p className="disclaimer">{DISCLAIMER}</p>
        <p className="dim">
          Built on the Zama Protocol (FHEVM) · Sepolia testnet
          {GAME && (
            <>
              {" · "}
              <a href={`${EXPLORER}/address/${GAME}`} target="_blank" rel="noreferrer">
                contract
              </a>
            </>
          )}
        </p>
      </footer>
    </div>
  );
}
