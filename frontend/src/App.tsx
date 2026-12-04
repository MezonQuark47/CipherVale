import { useEffect, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { HowToPlay } from "./components/HowToPlay";
import { Landing } from "./components/Landing";
import { Starfield } from "./components/Starfield";
import { Table } from "./components/Table";
import { WalletButton } from "./components/Wallet";
import { DISCLAIMER, EXPLORER, GAME } from "./config";
import { sound, useSoundEnabled } from "./lib/sound";
import { scrollToChapter } from "./lib/stage";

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

/** The bar turns solid once you scroll, and slides away while you scroll down. */
function useNavState() {
  const [state, setState] = useState({ solid: false, hide: false });
  useEffect(() => {
    let last = scrollY;
    const on = () => {
      const y = scrollY;
      setState({ solid: y > 80, hide: y > last && y > innerHeight * 0.8 });
      last = y;
    };
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);
  return state;
}

export default function App() {
  const [tableId, setTableId] = useState<bigint | null>(readRoute);
  const [howto, setHowto] = useState(firstVisit);
  const soundOn = useSoundEnabled();
  const nav = useNavState();

  useEffect(() => {
    const onHash = () => setTableId(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const open = (id: bigint) => {
    window.location.hash = `#/table/${id}`;
    window.scrollTo({ top: 0 });
  };
  const landing = tableId === null;

  return (
    <div className="app">
      {landing && <Starfield />}

      <header className={`topbar ll-nav ${nav.solid ? "solid" : ""} ${nav.hide && landing ? "hide" : ""}`}>
        <a className="wordmark" href="#/">
          <i /> Ciphervale
        </a>
        <nav className="nav">
          {landing ? (
            <>
              <button className="nav-link" onClick={() => scrollToChapter("#ll-rite")}>
                The night
              </button>
              <button className="nav-link" onClick={() => scrollToChapter("#ll-cast")}>
                The cast
              </button>
              <button className="nav-link" onClick={() => scrollToChapter("#ll-tables")}>
                Tables
              </button>
            </>
          ) : (
            <a href="#/">Tables</a>
          )}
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

      <ErrorBoundary label={landing ? "the landing page" : "this table"} key={String(tableId)}>
        {landing ? <Landing open={open} /> : <Table id={tableId} back={() => (window.location.hash = "#/")} />}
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
