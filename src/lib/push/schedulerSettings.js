// Whether this server process should run the push job itself. On by default
// for a long-running production server (Coolify, Docker, `next start`); turn
// it off with PUSH_SCHEDULER=off when an external scheduler calls
// /api/jobs/push instead. Serverless hosts (Vercel) can't keep timers alive,
// so it stays off there unless forced on.
export function isPushSchedulerEnabled(environment = process.env) {
  const setting = environment.PUSH_SCHEDULER?.trim().toLowerCase();
  if (setting === "off" || setting === "false" || setting === "0") return false;
  if (setting === "on" || setting === "true" || setting === "1") return true;
  return environment.NODE_ENV === "production" && !environment.VERCEL;
}
