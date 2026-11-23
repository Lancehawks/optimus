import { after } from "next/server";
import * as appDb from "@/lib/db";
import { logError } from "@/lib/logger";
import { dispatchPushDeliveries, enqueuePushDeliveries } from "@/lib/push/delivery";

// Pushes the given notifications once the response has gone out, so a request
// never waits on a push service. The every-minute job's sweep retries anything
// this misses (for example if the function is frozen first).
export function queuePushAfterResponse(notificationIds) {
  const ids = [...new Set((notificationIds || []).filter(Boolean))];
  if (ids.length === 0) return;
  after(async () => {
    try {
      await enqueuePushDeliveries(appDb, { notificationIds: ids });
      await dispatchPushDeliveries(appDb, { notificationIds: ids, deadline: Date.now() + 10_000 });
    } catch (error) {
      logError("push.after_response_failed", error);
    }
  });
}
