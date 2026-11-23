import { connection } from "next/server";
import * as appDb from "@/lib/db";
import { apiError, apiNoStoreResponse } from "@/lib/apiUtils";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { logError, logInfo } from "@/lib/logger";
import {
  cleanupPushRecords,
  dispatchPushDeliveries,
  enqueuePushDeliveries,
  processExpoReceipts,
} from "@/lib/push/delivery";
import { listVisibleEvents } from "@/lib/push/eventSource";
import { generateReminders } from "@/lib/push/reminders";

export const maxDuration = 60;

// Runs every minute (vercel.json): creates due reminders, sends every pending
// push, checks Expo receipts, and prunes old rows. Each step is idempotent, so
// overlapping or repeated runs are safe.
export async function GET(request) {
  await connection();
  if (!isAuthorizedCronRequest(request)) return apiError("Unauthorized", 401);

  const startedAt = Date.now();
  const summary = { reminders: 0, queued: 0, dispatched: 0, receipts: 0 };
  try {
    const reminders = await generateReminders(
      { db: appDb, listEvents: listVisibleEvents },
      new Date(),
      { onError: (error, userId) => logError("push.reminders_failed", error, { userId }) }
    );
    summary.reminders = reminders.length;
    summary.queued = await enqueuePushDeliveries(appDb);
    summary.dispatched = await dispatchPushDeliveries(appDb, { deadline: startedAt + 40_000 });
    try {
      summary.receipts = await processExpoReceipts(appDb);
    } catch (error) {
      logError("push.receipts_failed", error);
    }
    // Prune once an hour rather than every minute.
    if (new Date().getUTCMinutes() === 0) await cleanupPushRecords(appDb);

    if (summary.reminders || summary.dispatched) logInfo("push.job", summary);
    return apiNoStoreResponse({ ok: true, ...summary });
  } catch (error) {
    logError("push.job_failed", error, summary);
    return apiError("Push job failed", 500);
  }
}
