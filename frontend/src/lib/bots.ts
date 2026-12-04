// The optional bot service (bots/src/serve.ts). Browser bots ask it for a little Sepolia gas.
export const BOT_SERVICE = (import.meta.env.VITE_BOT_SERVICE_URL as string | undefined)?.replace(/\/$/, "") ?? "";
