import { useEffect, useState } from "react";
import { RoleEmblem } from "./scene/Avatar";

const STEPS = [
  {
    title: "Get ready",
    body: (
      <>
        Install MetaMask (or any browser wallet) and switch to <b>Sepolia</b>. Empty wallet? Press <b>get some free</b> in
        the top bar and the site sends you a little test ETH, or use a faucet such as{" "}
        <a href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia" target="_blank" rel="noreferrer">
          Google Cloud
        </a>{" "}
        or the{" "}
        <a href="https://sepolia-faucet.pk910.de/" target="_blank" rel="noreferrer">
          PoW faucet
        </a>
        . Paid tables use VALE, a confidential test token: mint it with “+ faucet” in the header.
      </>
    ),
  },
  {
    title: "Take a seat",
    body: (
      <>
        Open a table or join one. 5 to 8 players. Playing alone? Press <b>Play now</b> and four bots join you; at any free
        table, <b>Fill with bots</b> does the same. Bots are ordinary players that only know their own role. The host
        deals the roles when the table is ready.
      </>
    ),
  },
  {
    title: "Break your seal",
    body: (
      <>
        Your role was dealt inside the contract from encrypted randomness. Click the wax seal and sign once: your browser
        decrypts it. Nobody else, not even the host, can see it.
      </>
    ),
  },
  {
    title: "Night",
    body: (
      <>
        Every living player seals one choice. Shades mark a victim, the Oracle inspects, the Warden shields, everyone
        else keeps a decoy vigil, so the chain cannot tell roles apart. Your lantern lights up once your action is sealed.
      </>
    ),
  },
  {
    title: "Day",
    body: (
      <>
        Only the verdict is opened: who fell, and their role. Talk at the table, then cast a <b>secret ballot</b>. Ties
        banish nobody. Every verdict is checked onchain against the KMS signature.
      </>
    ),
  },
  {
    title: "The end",
    body: (
      <>
        The village wins when every Shade is gone; the Shades win when they match the living. Then every role and every
        night action is unsealed, so anyone can replay and audit the whole game.
      </>
    ),
  },
];

const ROLE_CARDS = [
  { role: 1, name: "Shade", text: "Marks a victim each night. Sees fellow Shades, and cannot mark them." },
  { role: 2, name: "Oracle", text: "Learns privately whether one player is a Shade." },
  { role: 3, name: "Warden", text: "Shields one player; never the same one two nights running." },
  { role: 0, name: "Villager", text: "No power but the vote. Read the table." },
  { role: 4, name: "Jester", text: "Optional. Wins if the village banishes them by day." },
];

export function HowToPlay({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  // Escape closes; the arrow keys page through the steps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setStep((i) => Math.min(STEPS.length - 1, i + 1));
      if (e.key === "ArrowLeft") setStep((i) => Math.max(0, i - 1));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="howto" onClick={onClose}>
      <div className="howto-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="How to play">
        <button className="howto-close link dim" onClick={onClose} aria-label="Close">
          close ✕
        </button>
        <p className="eyebrow">
          How to play · {step + 1} / {STEPS.length}
        </p>
        <h2>{s.title}</h2>
        <p className="howto-body">{s.body}</p>
        {step === 0 && (
          <div className="howto-roles">
            {ROLE_CARDS.map((r) => (
              <div key={r.role} className="howto-role">
                <RoleEmblem role={r.role} size={34} />
                <div>
                  <b>{r.name}</b>
                  <span>{r.text}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="howto-dots">
          {STEPS.map((_, i) => (
            <button key={i} className={i === step ? "on" : ""} onClick={() => setStep(i)} aria-label={`Step ${i + 1}`} />
          ))}
        </div>
        <div className="howto-nav">
          <button className="btn btn-ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </button>
          {step < STEPS.length - 1 ? (
            <button className="btn btn-ember" onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <button className="btn btn-ember" onClick={onClose}>
              Find a table
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
