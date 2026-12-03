// Client for the optional bot service (bots/src/serve.ts). Bots are ordinary players.
export const BOT_SERVICE = (import.meta.env.VITE_BOT_SERVICE_URL as string | undefined)?.replace(/\/$/, "") ?? "";

export async function fillWithBots(gameId: bigint, count?: number): Promise<{ seated: number }> {
  const res = await fetch(`${BOT_SERVICE}/fill`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId: gameId.toString(), count }),
  });
  const body = (await res.json().catch(() => ({}))) as { seated?: number; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Bot service answered ${res.status}`);
  return { seated: body.seated ?? 0 };
}
