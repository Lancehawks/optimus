import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { api } from "@/lib/api";
import { EAS_PROJECT_ID } from "@/lib/config";

// Push on Android goes through Expo's push service (FCM underneath). The
// server ties each registration to this app's session, so signing out stops
// pushes to this phone.

const INSTALLATION_KEY = "optimus.installationId";

export type PushState = "unavailable" | "denied" | "off" | "on";

export async function getInstallationId() {
  let id = await SecureStore.getItemAsync(INSTALLATION_KEY);
  if (!id) {
    id = `${Platform.OS}-${Crypto.randomUUID()}`;
    await SecureStore.setItemAsync(INSTALLATION_KEY, id);
  }
  return id;
}

// expo-notifications re-exports AndroidImportance through nested `export *`,
// which eslint-plugin-import cannot follow; TypeScript resolves it.
// eslint-disable-next-line import/namespace
const { AndroidImportance } = Notifications;

// The server sends reminders on "reminders" and everything else on "updates".
// Android 13+ only shows the permission prompt once a channel exists.
export async function ensureNotificationChannels() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("reminders", {
    name: "Reminders",
    description: "Event reminders and your morning agenda",
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: "#3346d3",
  });
  await Notifications.setNotificationChannelAsync("updates", {
    name: "Project updates",
    description: "Project invitations and responses",
    importance: AndroidImportance.DEFAULT,
  });
}

// Registers this phone with the server. With `prompt`, asks for permission
// if it hasn't been decided; without it, only refreshes an existing grant.
export async function registerForPush({ prompt }: { prompt: boolean }): Promise<PushState> {
  if (!Device.isDevice) return "unavailable";
  await ensureNotificationChannels();

  let permission = await Notifications.getPermissionsAsync();
  if (permission.status !== "granted" && prompt && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (permission.status !== "granted") return permission.canAskAgain ? "off" : "denied";

  if (!EAS_PROJECT_ID) {
    throw new Error("This build has no EAS project ID, so it can't receive push notifications.");
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID });
  await api("/notifications/push", {
    method: "POST",
    body: {
      channel: "expo",
      platform: Platform.OS === "ios" ? "ios" : "android",
      installationId: await getInstallationId(),
      token,
      deviceName: Device.modelName ?? undefined,
      appVersion: Application.nativeApplicationVersion ?? undefined,
    },
  });
  return "on";
}

export async function unregisterForPush() {
  const installationId = await getInstallationId();
  await api(`/notifications/push?installationId=${encodeURIComponent(installationId)}`, { method: "DELETE" });
}

export async function getPushState(): Promise<PushState> {
  if (!Device.isDevice) return "unavailable";
  const permission = await Notifications.getPermissionsAsync();
  if (permission.status !== "granted") return permission.canAskAgain ? "off" : "denied";
  const installationId = await getInstallationId();
  const status = await api<{ registered: boolean }>(
    `/notifications/push?installationId=${encodeURIComponent(installationId)}`
  );
  return status.registered ? "on" : "off";
}

export async function sendTestPush() {
  return api<{ devices: { status: string; deviceName: string | null }[] }>("/notifications/push/test", {
    method: "POST",
  });
}

// Maps the web path a push or notification carries to a screen in this app.
export function routeForPush(data: Record<string, unknown> | undefined): string {
  const href = typeof data?.href === "string" ? data.href : "";
  // Only plain IDs and dates, so a value can't point at another route.
  const param = (name: string) => href.match(new RegExp(`[?&]${name}=([A-Za-z0-9-]+)(?:[&#]|$)`))?.[1];
  if (data?.type === "project_invitation" || data?.type === "project_invitation_accepted") return "/notifications";
  // The morning agenda and a snoozed review both open the morning review.
  if (data?.type === "daily_agenda" || data?.type === "morning_review") return "/review";
  if (href.startsWith("/calendar")) {
    const date = param("date");
    return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `/calendar?date=${date}` : "/calendar";
  }
  if (href.startsWith("/tasks")) {
    const id = param("task_id");
    return id ? `/task/${id}` : "/tasks";
  }
  if (href.startsWith("/notes")) {
    const id = param("note_id");
    return id ? `/note/${id}` : "/notes";
  }
  if (href.startsWith("/settings")) return "/more";
  return "/";
}

export async function markPushRead(data: Record<string, unknown> | undefined) {
  const id = typeof data?.notificationId === "string" ? data.notificationId : null;
  if (!id) return;
  await api(`/notifications/${encodeURIComponent(id)}`, { method: "PATCH" }).catch(() => {});
}
