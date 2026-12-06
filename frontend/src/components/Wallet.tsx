import { useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import { useAccount, useConnect, useConnection, useDisconnect, useReadContract, useSwitchChain } from "wagmi";
import { sepolia } from "wagmi/chains";
import { TOKEN, TOKEN_ABI } from "../config";
import { formatVale, shortAddr, useFhe, useGameTx } from "../lib/game";
import { PUBLIC_FAUCET, useGas } from "../lib/gas";

export function WalletButton() {
  const { address, isConnected } = useAccount();
  const { chainId } = useConnection(); // the wallet's real network, not the app default
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();

  if (!isConnected) return <WalletPicker connectors={connectors} connect={connect} isPending={isPending} />;
  if (chainId !== sepolia.id) {
    return (
      <button className="btn btn-wax" onClick={() => switchChain({ chainId: sepolia.id })}>
        Switch to Sepolia
      </button>
    );
  }
  return (
    <div className="wallet">
      <GasPill />
      <ValePurse />
      <button className="wallet-addr mono" title="Disconnect" onClick={() => disconnect()}>
        {shortAddr(address)}
      </button>
    </div>
  );
}

type Connectors = ReturnType<typeof useConnect>["connectors"];

/**
 * Lists every installed wallet (EIP-6963 discovery), so a user with several extensions
 * (MetaMask, OKX, Rabby…) picks the one they want instead of whichever grabbed window.ethereum.
 */
function WalletPicker({
  connectors,
  connect,
  isPending,
}: {
  connectors: Connectors;
  connect: ReturnType<typeof useConnect>["connect"];
  isPending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Any "Connect a wallet" button in the app opens this picker.
  useEffect(() => {
    const show = () => setOpen(true);
    addEventListener("ll:connect", show);
    return () => removeEventListener("ll:connect", show);
  }, []);
  // It closes on Escape, on a click elsewhere and when the page changes.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown);
    addEventListener("hashchange", close);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pointerdown", onDown);
      removeEventListener("hashchange", close);
    };
  }, [open]);
  // The generic "Injected" connector duplicates a discovered wallet; show it only if nothing was discovered.
  const discovered = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  const list = discovered.length ? discovered : connectors;

  return (
    <div className="picker" ref={box}>
      <button className="btn btn-ember" disabled={isPending} onClick={() => setOpen((o) => !o)}>
        {isPending ? "Opening wallet…" : "Connect wallet"}
      </button>
      {open && (
        <div className="picker-menu" role="menu">
          <p className="picker-title">Choose a wallet</p>
          {list.length === 0 && <p className="dim">No browser wallet found. Install MetaMask to play.</p>}
          {list.map((c) => (
            <button
              key={c.uid}
              className="picker-item"
              role="menuitem"
              onClick={() => {
                setError(null);
                connect(
                  { connector: c },
                  {
                    onSuccess: () => setOpen(false),
                    onError: (e) => setError(/reject|denied/i.test(e.message) ? "Request declined in the wallet." : e.message.split("\n")[0]),
                  },
                );
              }}
            >
              {c.icon ? <img src={c.icon} alt="" width={22} height={22} /> : <span className="picker-dot" />}
              <span>{c.name}</span>
            </button>
          ))}
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** Shown only when the wallet is short of Sepolia ETH: one click asks the drip for some. */
function GasPill() {
  const gas = useGas();
  const { step, error, amount } = gas.drip;
  if (step === "asking" || step === "waiting") {
    return (
      <span className="gas-pill busy" role="status">
        <span className="spinner" /> {step === "asking" ? "Asking for test ETH…" : `${amount} test ETH on its way…`}
      </span>
    );
  }
  if (step === "done" && amount && !gas.low) return <span className="gas-pill ok">✓ {amount} test ETH received</span>;
  if (!gas.low) return null;
  if (!gas.canDrip || step === "error") {
    return (
      <span className="gas-pill warn" title={error}>
        {gas.canDrip && error ? `${error} ` : "Low on Sepolia ETH · "}
        {gas.canDrip && (
          <button className="link" onClick={() => void gas.ask()}>
            retry
          </button>
        )}
        {gas.canDrip && " · "}
        <a href={PUBLIC_FAUCET} target="_blank" rel="noreferrer">
          public faucet ↗
        </a>
      </span>
    );
  }
  return (
    <button className="gas-pill warn" onClick={() => void gas.ask()} title={`Your wallet holds ${gas.eth} Sepolia ETH`}>
      Low on Sepolia ETH · <b>get some free</b>
    </button>
  );
}

/** Confidential VALE balance: stored encrypted, decrypted only for the owner on request. */
function ValePurse() {
  const { address } = useAccount();
  const { userDecrypt } = useFhe();
  const tx = useGameTx();
  const [balance, setBalance] = useState<bigint | null>(null);
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const handle = useReadContract({
    address: TOKEN,
    abi: TOKEN_ABI,
    functionName: "confidentialBalanceOf",
    args: [address!],
    query: { enabled: Boolean(address && TOKEN), refetchInterval: 8000 },
  });

  async function reveal() {
    setReading(true);
    setErr(null);
    try {
      const h = handle.data as Hex;
      const out = await userDecrypt(TOKEN, [h]);
      setBalance(BigInt((out[h] as bigint | undefined) ?? 0n));
    } catch (e) {
      setErr("Could not decrypt balance");
      console.error(e);
    } finally {
      setReading(false);
    }
  }

  async function faucet() {
    const ok = await tx.send("faucet", [], undefined, "token");
    if (ok) {
      await handle.refetch();
      setBalance(null);
    }
  }

  return (
    <div className="purse" title="VALE is an ERC-7984 confidential token. Your balance is encrypted onchain.">
      <span className="purse-coin">◎</span>
      {balance === null ? (
        <button className="link" onClick={reveal} disabled={reading || !handle.data}>
          {reading ? "unsealing…" : "•••• VALE"}
        </button>
      ) : (
        <span className="mono">{formatVale(balance)} VALE</span>
      )}
      <button className="link dim" onClick={faucet} disabled={tx.busy} title="Mint 100 test VALE (hourly)">
        {tx.busy ? "minting…" : "+ faucet"}
      </button>
      {(err || tx.error) && <span className="purse-err">{err || tx.error}</span>}
    </div>
  );
}
