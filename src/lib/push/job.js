import * as appDb from "@/lib/db";
import { logError, logInfo } from "@/lib/logger";
import {
  cleanupPushRecords,
  dispatchPushDeliveries,
  enqueuePushDeliveries,
  processExpoReceipts,
} from "@/lib/push/delivery";
import { listVisibleEvents } from "@/lib/push/eventSource";
import { generateReminders } from "@/lib/push/reminders";

// One pass of the push job: create due reminders, send every pending push,
// check Expo receipts, and prune old rows once an hour. Every step is
// idempotent, so overlapping runs (two containers during a deploy, or the
// scheduler plus a manual call) never send anything twice.
export async function runPushJob({ deadlineMs = 40_000, now = new Date() } = {}) {
  const startedAt = Date.now();
  const summary = { reminders: 0, queued: 0, dispatched: 0, receipts: 0 };

  const reminders = await generateReminders(
    { db: appDb, listEvents: listVisibleEvents },
    now,
    { onError: (error, userId) => logError("push.reminders_failed", error, { userId }) }
  );
  summary.reminders = reminders.length;
  summary.queued = await enqueuePushDeliveries(appDb);
  summary.dispatched = await dispatchPushDeliveries(appDb, { deadline: startedAt + deadlineMs });
  try {
    summary.receipts = await processExpoReceipts(appDb);
  } catch (error) {
    logError("push.receipts_failed", error);
  }
  if (now.getUTCMinutes() === 0) await cleanupPushRecords(appDb);

  if (summary.reminders || summary.dispatched) logInfo("push.job", summary);
  return summary;
}
