import { logError } from "@/lib/logger";
import { runPushJob } from "@/lib/push/job";

const INTERVAL_MS = 60_000;
// Run a couple of seconds into each minute, after the minute has turned.
const OFFSET_MS = 2_000;

let started = false;

export { isPushSchedulerEnabled } from "./schedulerSettings.js";

export function startPushScheduler() {
  if (started) return;
  started = true;

  let running = false;
  const tick = async () => {
    // A slow run (many pushes, a slow push service) is never doubled up.
    if (running) return;
    running = true;
    try {
      await runPushJob({ deadlineMs: 45_000 });
    } catch (error) {
      logError("push.scheduler_failed", error);
    } finally {
      running = false;
    }
  };

  const firstDelay = INTERVAL_MS - (Date.now() % INTERVAL_MS) + OFFSET_MS;
  // unref(): the timers never hold the process open during a graceful shutdown.
  setTimeout(() => {
    tick();
    setInterval(tick, INTERVAL_MS).unref();
  }, firstDelay).unref();
}
