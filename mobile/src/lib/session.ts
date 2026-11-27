import * as SecureStore from "expo-secure-store";

// The session token lives only in the Android Keystore-backed secure store.
const SESSION_KEY = "optimus.session";

export type StoredSession = { token: string; expiresAt: string };

export async function loadSession(): Promise<StoredSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    if (typeof session?.token === "string" && typeof session?.expiresAt === "string") return session;
  } catch {
    // Unreadable entries are treated as signed out.
  }
  return null;
}

export async function saveSession(session: StoredSession) {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function clearSession() {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
