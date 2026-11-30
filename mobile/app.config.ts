import fs from "node:fs";
import type { ConfigContext, ExpoConfig } from "expo/config";

// Deployment-specific values come from the environment (set them in eas.json
// build profiles or on expo.dev), so nothing here is tied to one server.
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "https://optimus.lancehawks.com";
const ANDROID_PACKAGE = process.env.ANDROID_PACKAGE ?? "com.lancehawks.optimus";
// The Expo organization that owns the app on expo.dev. Without it, EAS uses
// whichever account is signed in on the computer.
const EXPO_OWNER = process.env.EXPO_OWNER ?? "lancehawks";
// The project ID that `eas init` prints (public, not a secret). Push tokens
// and over-the-air updates need it. It's written here, not only read from the
// environment, because EAS's build servers don't have your local variables.
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID || "d92da5fa-ae04-4775-859a-ce1ff01f6056";
// Firebase config for push on Android. EAS can supply it as a file secret.
const GOOGLE_SERVICES_FILE = process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json";

const appLinkHost = new URL(API_URL).host;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Optimus",
  slug: "optimus",
  owner: EXPO_OWNER,
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  scheme: "optimus",
  userInterfaceStyle: "automatic",
  runtimeVersion: { policy: "appVersion" },
  ...(EAS_PROJECT_ID ? { updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}` } } : {}),
  android: {
    package: ANDROID_PACKAGE,
    adaptiveIcon: {
      backgroundColor: "#f4f3f0",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    ...(fs.existsSync(GOOGLE_SERVICES_FILE) ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
    // Google Calendar sign-in returns here through a verified App Link; the
    // server publishes the matching /.well-known/assetlinks.json.
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "https", host: appLinkHost, pathPrefix: "/mobile/oauth/google" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
    predictiveBackGestureEnabled: false,
  },
  ios: {
    supportsTablet: true,
  },
  web: {
    favicon: "./assets/favicon.png",
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-web-browser",
    "@react-native-community/datetimepicker",
    [
      "expo-notifications",
      {
        icon: "./assets/notification-icon.png",
        color: "#3346d3",
        defaultChannel: "updates",
      },
    ],
  ],
  extra: {
    apiUrl: API_URL,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
