import { connection } from "next/server";
import { apiError, apiNoStoreResponse } from "@/lib/apiUtils";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { logError } from "@/lib/logger";
import { runPushJob } from "@/lib/push/job";

export const maxDuration = 60;

// Runs the push job on demand. The server normally runs it itself every
// minute (src/lib/push/scheduler.js); this endpoint is for an external
// scheduler (with PUSH_SCHEDULER=off) or a manual run. Requires
// `Authorization: Bearer $CRON_SECRET`.
export async function GET(request) {
  await connection();
  if (!isAuthorizedCronRequest(request)) return apiError("Unauthorized", 401);

  try {
    const summary = await runPushJob();
    return apiNoStoreResponse({ ok: true, ...summary });
  } catch (error) {
    logError("push.job_failed", error);
    return apiError("Push job failed", 500);
  }
}
