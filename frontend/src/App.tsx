import { useEffect, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { HowToPlay } from "./components/HowToPlay";
import { Landing } from "./components/Landing";
import { Starfield } from "./components/Starfield";
import { Table } from "./components/Table";
import { TablesPage } from "./components/TablesPage";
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

type Route = { page: "landing" } | { page: "tables" } | { page: "table"; id: bigint };

function readRoute(): Route {
  const m = /^#\/table\/(\d+)/.exec(window.location.hash);
  if (m) return { page: "table", id: BigInt(m[1]) };
  if (window.location.hash.startsWith("#/tables")) return { page: "tables" };
  return { page: "landing" };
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
  const [route, setRoute] = useState<Route>(readRoute);
  // The landing page tells the story itself; the guide opens the first time someone reaches the tables.
  const [howto, setHowto] = useState(() => route.page !== "landing" && firstVisit());
  const soundOn = useSoundEnabled();
  const nav = useNavState();

  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    const onHash = () => {
      const r = readRoute();
      setRoute(r);
      window.scrollTo({ top: 0 });
      // A new page closes the guide, except on the first visit to the tables, where it opens once.
      setHowto(r.page !== "landing" && firstVisit());
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const open = (id: bigint) => {
    window.location.hash = `#/table/${id}`;
  };
  const landing = route.page === "landing";

  return (
    <div className="app">
      {route.page !== "table" && <Starfield />}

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
            </>
          ) : (
            <a href="#/">The story</a>
          )}
          <a href="#/tables" className={route.page === "tables" ? "on" : ""}>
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

      <ErrorBoundary label={route.page === "table" ? "this table" : "this page"} key={route.page === "table" ? String(route.id) : route.page}>
        {route.page === "landing" && <Landing open={open} />}
        {route.page === "tables" && <TablesPage open={open} />}
        {route.page === "table" && <Table id={route.id} back={() => (window.location.hash = "#/tables")} />}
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
