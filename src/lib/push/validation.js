const EXPO_PUSH_TOKEN_PATTERN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;
const INSTALLATION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+={0,2}$/;

// The server sends an HTTPS request to whatever endpoint a browser registers,
// so only the browsers' own push services are accepted. Anything else would let
// a signed-in member point the server at an arbitrary host.
const WEB_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);
const WEB_PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

export function isExpoPushToken(value) {
  return typeof value === "string"
    && value.length >= 20
    && value.length <= 512
    && EXPO_PUSH_TOKEN_PATTERN.test(value);
}

export function isAllowedWebPushEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return WEB_PUSH_HOSTS.has(host) || WEB_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function base64urlKey(value, minLength, maxLength) {
  return typeof value === "string"
    && value.length >= minLength
    && value.length <= maxLength
    && BASE64URL_PATTERN.test(value);
}

export function normalizeWebPushSubscription(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : null;
  if (!source || !isAllowedWebPushEndpoint(source.endpoint)) {
    return { error: "A valid Web Push subscription is required" };
  }
  const keys = source.keys && typeof source.keys === "object" ? source.keys : {};
  // p256dh is an uncompressed P-256 point (65 bytes, 87 base64url chars);
  // auth is a 16-byte secret (22 chars). Allow padding and minor variance.
  if (!base64urlKey(keys.p256dh, 80, 100) || !base64urlKey(keys.auth, 16, 32)) {
    return { error: "A valid Web Push subscription is required" };
  }
  return {
    value: {
      endpoint: source.endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    },
  };
}

export function normalizeInstallationId(value) {
  if (typeof value !== "string" || !INSTALLATION_ID_PATTERN.test(value.trim())) {
    return {
      error: "installationId must be 8-128 characters using letters, numbers, dots, colons, underscores, or hyphens",
    };
  }
  return { value: value.trim() };
}

function optionalText(value, field, maxLength) {
  if (value === undefined || value === null || value === "") return { value: null };
  if (typeof value !== "string") return { error: `${field} must be a string` };
  const normalized = value.trim();
  if (!normalized) return { value: null };
  return { value: normalized.slice(0, maxLength) };
}

// Returns { value: { channel, platform, installationId, destination, deviceName, appVersion } }
// where destination is the string that gets encrypted: the Expo token, or the
// Web Push subscription as JSON.
export function normalizePushRegistration(input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const channel = source.channel === "web" ? "web" : source.channel === "expo" ? "expo" : null;
  if (!channel) return { error: "channel must be expo or web" };

  const installationId = normalizeInstallationId(source.installationId);
  if (installationId.error) return installationId;

  const deviceName = optionalText(source.deviceName, "deviceName", 120);
  if (deviceName.error) return deviceName;
  const appVersion = optionalText(source.appVersion, "appVersion", 50);
  if (appVersion.error) return appVersion;

  let platform;
  let destination;
  if (channel === "expo") {
    const token = typeof source.token === "string" ? source.token.trim() : "";
    if (!isExpoPushToken(token)) return { error: "A valid Expo push token is required" };
    platform = typeof source.platform === "string" ? source.platform.trim().toLowerCase() : "";
    if (!["android", "ios"].includes(platform)) return { error: "platform must be android or ios" };
    destination = token;
  } else {
    const subscription = normalizeWebPushSubscription(source.subscription);
    if (subscription.error) return subscription;
    platform = "web";
    destination = JSON.stringify(subscription.value);
  }

  return {
    value: {
      channel,
      platform,
      installationId: installationId.value,
      destination,
      deviceName: deviceName.value,
      appVersion: appVersion.value,
    },
  };
}

// The uniqueness hash covers the part that identifies the device: the Expo
// token, or the Web Push endpoint (keys can rotate for the same endpoint).
export function pushDestinationIdentity(channel, destination) {
  if (channel === "web") {
    try {
      return `web:${JSON.parse(destination).endpoint}`;
    } catch {
      return `web:${destination}`;
    }
  }
  return `expo:${destination}`;
}
