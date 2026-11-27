import * as appDb from "@/lib/db";
import { apiError, apiNoStoreResponse, withAuth } from "@/lib/apiUtils";
import { getTokenFromRequest } from "@/lib/auth";
import { logError } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  findPushSubscription,
  PushSubscriptionConflictError,
  PushSubscriptionLimitError,
  registerPushSubscription,
  unregisterPushSubscription,
} from "@/lib/push/subscriptions";
import { normalizeInstallationId, normalizePushRegistration } from "@/lib/push/validation";
import { getVapidConfiguration } from "@/lib/push/webPushSender";

// GET    ?installationId=…  push configuration and whether this device is registered
// POST   { channel, installationId, ... }  register or refresh this device
// DELETE ?installationId=…  stop pushes to this device
//
// Registrations are bound to the calling session (cookie on the web, bearer
// token in the app), so signing out of that session removes them.

export const GET = withAuth(async (request) => {
  const installationId = normalizeInstallationId(request.nextUrl.searchParams.get("installationId") || "");
  try {
    const subscription = installationId.value
      ? await findPushSubscription(appDb, request.user.id, installationId.value)
      : null;
    return apiNoStoreResponse({
      webPushPublicKey: getVapidConfiguration()?.publicKey || null,
      registered: Boolean(subscription),
      subscription,
    });
  } catch (error) {
    logError("push.status_failed", error);
    return apiError("Internal server error", 500);
  }
});

export const POST = withAuth(async (request) => {
  const body = await request.json().catch(() => null);
  const registration = normalizePushRegistration(body);
  if (registration.error) return apiError(registration.error, 400);
  if (registration.value.channel === "web" && !getVapidConfiguration()) {
    return apiError("Web push is not configured on this server", 503);
  }

  try {
    const limit = await checkRateLimit(request, {
      scope: "push_register",
      identifier: request.user.id,
      limit: 60,
      windowMs: 60 * 60 * 1000,
      perIp: false,
    });
    if (!limit.allowed) return apiError("Too many registrations. Try again later.", 429);

    const subscription = await registerPushSubscription(
      appDb,
      request.user.id,
      getTokenFromRequest(request),
      registration.value
    );
    if (!subscription) return apiError("Unauthorized", 401);
    return apiNoStoreResponse({ subscription });
  } catch (error) {
    if (error instanceof PushSubscriptionConflictError) return apiError(error.message, 409);
    if (error instanceof PushSubscriptionLimitError) return apiError(error.message, 409);
    logError("push.register_failed", error);
    return apiError("Internal server error", 500);
  }
});

export const DELETE = withAuth(async (request) => {
  const body = await request.json().catch(() => ({}));
  const installationId = normalizeInstallationId(
    request.nextUrl.searchParams.get("installationId") || body?.installationId || ""
  );
  if (installationId.error) return apiError(installationId.error, 400);

  try {
    const removed = await unregisterPushSubscription(appDb, request.user.id, installationId.value);
    return apiNoStoreResponse({ removed });
  } catch (error) {
    logError("push.unregister_failed", error);
    return apiError("Internal server error", 500);
  }
});
