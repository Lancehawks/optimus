import { API_URL } from "./config";
import { clearSession, loadSession, saveSession, type StoredSession } from "./session";

// Client for the Optimus API. Implements the mobile session contract in the
// server README: bearer token, `X-Optimus-Client: mobile`, and rotation through
// /auth/refresh before expiry, persisting the new token before using it.

export class ApiError extends Error {
  status: number;
  // The response body, for errors that carry more than a message (a note
  // save conflict returns the latest note).
  data: any;
  constructor(message: string, status: number, data: any = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

// Rotate once less than this remains on the seven-day session.
const REFRESH_WITHIN_MS = 2 * 24 * 60 * 60 * 1000;

let current: StoredSession | null = null;
let refreshing: Promise<StoredSession | null> | null = null;
let signedOutHandler: (() => void) | null = null;

export function onSignedOut(handler: (() => void) | null) {
  signedOutHandler = handler;
}

export async function restoreSession() {
  current = await loadSession();
  if (current && Date.parse(current.expiresAt) <= Date.now()) {
    await clearSession();
    current = null;
  }
  return current;
}

type RequestOptions = { method?: string; body?: unknown; token?: string | null };

function rawFetch(path: string, { method = "GET", body, token }: RequestOptions = {}) {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Optimus-Client": "mobile",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${API_URL}/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function readBody(response: Response): Promise<any> {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

async function forgetSession() {
  current = null;
  await clearSession();
  signedOutHandler?.();
}

async function sessionForRequest() {
  if (!current) return null;
  if (Date.parse(current.expiresAt) - Date.now() > REFRESH_WITHIN_MS) return current;

  refreshing ??= (async () => {
    const session = current;
    if (!session) return null;
    try {
      const response = await rawFetch("/auth/refresh", { method: "POST", token: session.token });
      if (response.status === 401) {
        await forgetSession();
        return null;
      }
      // A temporary failure keeps the current (still valid) token.
      if (!response.ok) return session;
      const next = (await readBody(response)) as StoredSession;
      await saveSession(next);
      current = next;
      return next;
    } catch {
      return session;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function api<T = unknown>(path: string, options: Omit<RequestOptions, "token"> = {}): Promise<T> {
  const session = await sessionForRequest();
  const response = await rawFetch(path, { ...options, token: session?.token });
  const data = await readBody(response);
  if (response.status === 401 && session) await forgetSession();
  if (!response.ok) throw new ApiError(data?.error || `Request failed (${response.status})`, response.status, data);
  return data as T;
}

export async function signInWithPassword(email: string, password: string) {
  const response = await rawFetch("/auth/login", { method: "POST", body: { email, password } });
  const data = await readBody(response);
  if (!response.ok) throw new ApiError(data?.error || "Sign-in failed", response.status);
  if (!data.token || !data.expiresAt) throw new ApiError("The server did not return a mobile session", 500);
  current = { token: data.token, expiresAt: data.expiresAt };
  await saveSession(current);
  return data.user as User;
}

export async function signOutOfServer() {
  const session = current;
  try {
    if (session) await rawFetch("/auth/logout", { method: "POST", token: session.token });
  } finally {
    await forgetSession();
  }
}

// Builds a query string, skipping empty values.
export function withQuery(path: string, params: Record<string, string | number | boolean | null | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export type User = {
  id: string;
  email: string;
  full_name?: string;
  fullName?: string;
  avatar_url?: string | null;
  timezone?: string;
};

export function displayName(user: User | null) {
  return user?.full_name || user?.fullName || user?.email || "";
}
