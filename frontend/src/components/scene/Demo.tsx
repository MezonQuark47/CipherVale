import { useEffect, useState } from "react";
import type { Address } from "viem";
import { Phase, useNow, type GameView } from "../../lib/game";
import type { TalkMessage } from "../../lib/talk";
import { Village } from "./Village";

// A living preview of a table for the landing page. Purely decorative: no chain reads.
const PLAYERS = [
  "0x9a41c3e07b1d55f2a6c0e4b8d7f1a2c3e5b7d9f1",
  "0x2c7f18aa93e04d6b5c1f0e9d8a7b6c5d4e3f2a1b",
  "0xd31b6e9f0a2c4b8d7e5f3a1c9b0d2e4f6a8c0b1d",
  "0x5e08a2f7c9d1b3e5a7c9e1f3b5d7f9a1c3e5b7d9",
  "0x7b9d2c4e6f8a0b2d4e6f8a0c2e4a6c8e0b2d4f6a",
  "0x4f1e3d5c7b9a1f3e5d7c9b1a3f5e7d9c1b3a5f7e",
] as Address[];

const LINES: [number, string][] = [
  [1, "Seat 4 has been very quiet. Too quiet."],
  [3, "I watched the fire all night. Nothing."],
  [5, "Trust no lantern that burns too bright."],
  [0, "My vote leans toward seat 5."],
  [4, "Someone here is lying. I can feel it."],
];

export function DemoVillage() {
  const now = useNow(1000);
  const [start] = useState(now);
  const [line, setLine] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setLine((l) => (l + 1) % LINES.length), 3600);
    return () => clearInterval(t);
  }, []);

  const cycle = 60;
  const elapsed = (now - start) % cycle;
  const acted = [0, 2, 5, 1, 3].slice(0, Math.min(5, Math.floor(elapsed / 6) + 1)).reduce((m, s) => m | (1 << s), 0);
  const game: GameView = {
    id: 0n,
    host: PLAYERS[0],
    phase: Phase.Night,
    winner: 0,
    maxPlayers: 6,
    playerCount: 6,
    shadeCount: 1,
    aliveMask: 0b111011, // seat 3 has fallen
    actedMask: acted,
    deadShades: 0,
    lastVictim: 2,
    lastBanished: 255,
    winnerCount: 0,
    round: 2,
    nightSeconds: cycle,
    daySeconds: cycle,
    deadline: now + (cycle - elapsed),
    entryFee: 0n,
    token: "0x0000000000000000000000000000000000000000",
    withJester: true,
    jesterWon: false,
  };
  const [seat, text] = LINES[line];
  const talk: TalkMessage[] = [{ id: String(line), at: now, seat, address: PLAYERS[seat], text }];

  return (
    <div className="demo-village">
      <Village
        game={game}
        players={PLAYERS}
        revealed={[255, 255, 3, 255, 255, 255]}
        me={null}
        secrets={{ role: null, mask: 0, visions: {} }}
        selected={null}
        onSelect={() => undefined}
        selectable={false}
        now={now}
        talk={talk}
      />
    </div>
  );
}
