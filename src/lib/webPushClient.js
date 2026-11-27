"use client";

// Browser side of web push: the service worker, the push subscription, and its
// registration with the server under a stable per-browser installation ID.

const INSTALLATION_CACHE = "optimus-push";
const INSTALLATION_KEY = "/installation-id";
const SERVICE_WORKER_URL = "/sw.js";

export function isWebPushSupported() {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window;
}

export function isIos() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

// iPhone Safari offers push only to the app installed on the home screen.
export function needsHomeScreenInstall() {
  return isIos() && !isStandalone();
}

function deviceName() {
  const agent = navigator.userAgent;
  const device = /iPhone/.test(agent) ? "iPhone"
    : /iPad/.test(agent) || isIos() ? "iPad"
      : /Android/.test(agent) ? "Android"
        : /Mac OS X/.test(agent) ? "Mac"
          : /Windows/.test(agent) ? "Windows"
            : /Linux/.test(agent) ? "Linux" : "Browser";
  const browser = /Edg\//.test(agent) ? "Edge"
    : /Firefox\//.test(agent) ? "Firefox"
      : /Chrome\//.test(agent) ? "Chrome"
        : /Safari\//.test(agent) ? "Safari" : "Browser";
  return isStandalone() ? `${device} · Optimus app` : `${device} · ${browser}`;
}

// Kept in Cache Storage, which the service worker can read too.
export async function getInstallationId() {
  const cache = await caches.open(INSTALLATION_CACHE);
  const stored = await cache.match(INSTALLATION_KEY);
  if (stored) return stored.text();
  const id = `web-${crypto.randomUUID()}`;
  await cache.put(INSTALLATION_KEY, new Response(id));
  return id;
}

function base64UrlToBytes(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function sameKey(subscription, publicKey) {
  const current = subscription?.options?.applicationServerKey;
  if (!current) return true; // Not exposed by every browser; trust the server's 403 handling.
  const expected = base64UrlToBytes(publicKey);
  const actual = new Uint8Array(current);
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
}

async function readJson(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || "Request failed");
    error.status = response.status;
    throw error;
  }
  return body;
}

async function fetchStatus(installationId) {
  return readJson(await fetch(`/api/notifications/push?installationId=${encodeURIComponent(installationId)}`, {
    credentials: "same-origin",
    cache: "no-store",
  }));
}

async function registerWithServer(installationId, subscription) {
  return readJson(await fetch("/api/notifications/push", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      channel: "web",
      installationId,
      subscription: subscription.toJSON(),
      deviceName: deviceName(),
    }),
  }));
}

export async function ensureServiceWorker() {
  return navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: "/", updateViaCache: "none" });
}

// "unsupported" | "install-required" | "denied" | "not-configured" | "off" | "on"
export async function getWebPushState() {
  if (needsHomeScreenInstall()) return { state: "install-required" };
  if (!isWebPushSupported()) return { state: "unsupported" };
  if (Notification.permission === "denied") return { state: "denied" };

  const installationId = await getInstallationId();
  const status = await fetchStatus(installationId);
  if (!status.webPushPublicKey) return { state: "not-configured" };

  const registration = await ensureServiceWorker();
  const subscription = await registration.pushManager.getSubscription();
  const on = Boolean(subscription && status.registered && Notification.permission === "granted");
  return { state: on ? "on" : "off", installationId };
}

// Must run from a tap or click: browsers only show the permission prompt then.
export async function enableWebPush() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { state: permission === "denied" ? "denied" : "off" };
  }

  const installationId = await getInstallationId();
  const status = await fetchStatus(installationId);
  if (!status.webPushPublicKey) return { state: "not-configured" };

  const registration = await ensureServiceWorker();
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription, status.webPushPublicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(status.webPushPublicKey),
    });
  }
  await registerWithServer(installationId, subscription);
  return { state: "on", installationId };
}

export async function disableWebPush() {
  const installationId = await getInstallationId();
  await fetch(`/api/notifications/push?installationId=${encodeURIComponent(installationId)}`, {
    method: "DELETE",
    credentials: "same-origin",
  });
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
  return { state: "off" };
}

// Called on every app load. Re-binds an existing subscription to the current
// session (a new sign-in creates a new session) and replaces one made with an
// old server key. Never prompts.
export async function refreshWebPushRegistration() {
  if (!isWebPushSupported() || Notification.permission !== "granted") return;
  const registration = await ensureServiceWorker();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  const installationId = await getInstallationId();
  const status = await fetchStatus(installationId);
  if (!status.webPushPublicKey) return;
  if (!sameKey(subscription, status.webPushPublicKey)) {
    await subscription.unsubscribe();
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(status.webPushPublicKey),
    });
  }
  await registerWithServer(installationId, subscription);
}

export async function sendTestPush() {
  return readJson(await fetch("/api/notifications/push/test", {
    method: "POST",
    credentials: "same-origin",
  }));
}
