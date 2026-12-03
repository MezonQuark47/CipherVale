// Every villager's look is derived from the wallet address, so a player keeps the same face across tables.

const CLOAKS = ["#7a3b2e", "#3f5a4a", "#4b4f7a", "#6b5a3a", "#5a3f63", "#2f5966", "#7a6a4a", "#5c3434", "#3d4a5c", "#61553f"];

export type Look = { cloak: string; hood: number; eyes: number; mark: number; lanternLeft: boolean };

export function lookFor(address?: string): Look {
  const h = (address ?? "0x0000000000").toLowerCase().replace(/^0x/, "");
  const n = (i: number) => parseInt(h.slice(i, i + 2) || "0", 16) || 0;
  return {
    cloak: CLOAKS[n(0) % CLOAKS.length],
    hood: n(2) % 3,
    eyes: n(4) % 4,
    mark: n(6) % 4,
    lanternLeft: n(8) % 2 === 0,
  };
}
