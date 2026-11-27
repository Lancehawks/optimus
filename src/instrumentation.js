import { logError } from "@/lib/logger";

export async function register() {
  // The push scheduler uses Node timers and the database; it never runs in
  // the Edge runtime.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { isPushSchedulerEnabled, startPushScheduler } = await import("@/lib/push/scheduler");
    if (isPushSchedulerEnabled()) startPushScheduler();
  }
}

export function onRequestError(error, request, context) {
  logError("request.unhandled_error", error, {
    method: request.method,
    path: request.path,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
  });
}
