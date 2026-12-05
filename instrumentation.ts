// Runs once when a Next.js server instance starts (next dev / next start).

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logUiStorePath } = await import("./src/web/store");
  logUiStorePath();
}
