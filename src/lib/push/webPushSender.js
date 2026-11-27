import { sendNotification, WebPushError } from "web-push";

const WEB_PUSH_TIMEOUT_MS = 10_000;

export function getVapidConfiguration() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim()
    || (process.env.NEXT_PUBLIC_SITE_URL?.startsWith("https://") ? process.env.NEXT_PUBLIC_SITE_URL.trim() : "");
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function isWebPushConfigured() {
  return Boolean(getVapidConfiguration());
}

// Outcome of one Web Push send:
//   "sent"    the push service accepted it
//   "gone"    the subscription no longer exists; delete it
//   "retry"   a temporary failure
//   "failed"  a permanent failure for this message
export async function sendWebPush(subscription, payload, { ttlSeconds = 3600, urgency = "normal", topic } = {}) {
  const vapid = getVapidConfiguration();
  if (!vapid) return { outcome: "failed", error: "WebPushNotConfigured" };

  try {
    await sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: vapid,
      TTL: ttlSeconds,
      urgency,
      ...(topic ? { topic } : {}),
      timeout: WEB_PUSH_TIMEOUT_MS,
    });
    return { outcome: "sent" };
  } catch (error) {
    const status = error instanceof WebPushError ? error.statusCode : null;
    if (status === 404 || status === 410) return { outcome: "gone", error: `WebPush${status}` };
    // 403 means the subscription was made with a different VAPID key; it can
    // never succeed, and the browser re-subscribes with the current key.
    if (status === 403) return { outcome: "gone", error: "WebPush403" };
    if (status === 400 || status === 413) return { outcome: "failed", error: `WebPush${status}` };
    return { outcome: "retry", error: status ? `WebPush${status}` : "WebPushTransportError" };
  }
}
