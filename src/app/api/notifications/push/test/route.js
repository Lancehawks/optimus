import * as appDb from "@/lib/db";
import { apiError, apiNoStoreResponse, withAuth } from "@/lib/apiUtils";
import { logError } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rateLimit";
import { dispatchPushDeliveries, enqueuePushDeliveries } from "@/lib/push/delivery";

// Sends a test push to every device the member has registered and reports
// what each push service said. The test row never appears in the
// notification center.
export const POST = withAuth(async (request) => {
  try {
    const limit = await checkRateLimit(request, {
      scope: "push_test",
      identifier: request.user.id,
      limit: 5,
      windowMs: 10 * 60 * 1000,
      perIp: false,
    });
    if (!limit.allowed) return apiError("Too many test pushes. Try again in a few minutes.", 429);

    const created = await appDb.query(
      `INSERT INTO notifications (user_id, type, title, body, metadata)
       VALUES ($1, 'push_test', 'Optimus', 'Test notification', '{"href": "/settings"}'::jsonb)
       RETURNING id`,
      [request.user.id]
    );
    const notificationId = created.rows[0].id;
    await enqueuePushDeliveries(appDb, { notificationIds: [notificationId] });
    await dispatchPushDeliveries(appDb, { notificationIds: [notificationId], deadline: Date.now() + 15_000 });

    const results = await appDb.query(
      `SELECT delivery.status, delivery.last_error, subscription.channel, subscription.platform,
              subscription.device_name, subscription.installation_id
       FROM push_deliveries delivery
       JOIN push_subscriptions subscription ON subscription.id = delivery.subscription_id
       WHERE delivery.notification_id = $1`,
      [notificationId]
    );
    return apiNoStoreResponse({
      devices: results.rows.map((row) => ({
        installationId: row.installation_id,
        channel: row.channel,
        platform: row.platform,
        deviceName: row.device_name,
        status: row.status,
        error: row.status === "sent" || row.status === "delivered" ? null : row.last_error,
      })),
    });
  } catch (error) {
    logError("push.test_failed", error);
    return apiError("Internal server error", 500);
  }
});
