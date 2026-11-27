import { isExpoPushToken } from "./validation.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
export const EXPO_SEND_LIMIT = 100;
export const EXPO_RECEIPT_LIMIT = 1000;
const EXPO_REQUEST_TIMEOUT_MS = 10_000;

export class ExpoPushRequestError extends Error {
  constructor(status) {
    super(status ? `Expo push request failed with status ${status}` : "Expo push request failed");
    this.name = "ExpoPushRequestError";
    this.status = status || null;
  }
}

function expoHeaders() {
  const headers = {
    Accept: "application/json",
    "Accept-Encoding": "gzip, deflate",
    "Content-Type": "application/json",
  };
  // Optional: with "enhanced push security" on in the Expo project, Expo only
  // accepts sends carrying this token.
  const accessToken = process.env.EXPO_PUSH_ACCESS_TOKEN?.trim();
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

async function postExpoJson(url, body, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: expoHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EXPO_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ExpoPushRequestError();
  }
  if (!response.ok) throw new ExpoPushRequestError(response.status);
  try {
    return await response.json();
  } catch {
    throw new ExpoPushRequestError(response.status);
  }
}

// Returns one ticket per message, in order: { status: "ok", id } or
// { status: "error", message, details: { error } }.
export async function sendExpoPushMessages(messages, { fetchImpl = fetch } = {}) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  if (messages.length > EXPO_SEND_LIMIT) {
    throw new RangeError(`Expo push batches cannot exceed ${EXPO_SEND_LIMIT} messages`);
  }
  if (messages.some((message) => !isExpoPushToken(message?.to))) {
    throw new TypeError("Expo push batch contains an invalid destination");
  }
  const payload = await postExpoJson(EXPO_PUSH_URL, messages, fetchImpl);
  if (!Array.isArray(payload?.data) || payload.data.length !== messages.length) {
    throw new ExpoPushRequestError(200);
  }
  return payload.data;
}

// Returns { [ticketId]: { status: "ok" } | { status: "error", details: { error } } }.
// Tickets whose receipts are not ready yet are absent.
export async function getExpoPushReceipts(ticketIds, { fetchImpl = fetch } = {}) {
  if (!Array.isArray(ticketIds) || ticketIds.length === 0) return {};
  if (ticketIds.length > EXPO_RECEIPT_LIMIT) {
    throw new RangeError(`Expo receipt batches cannot exceed ${EXPO_RECEIPT_LIMIT} tickets`);
  }
  const payload = await postExpoJson(EXPO_RECEIPTS_URL, { ids: ticketIds }, fetchImpl);
  if (!payload?.data || typeof payload.data !== "object" || Array.isArray(payload.data)) {
    throw new ExpoPushRequestError(200);
  }
  return payload.data;
}

export function expoErrorCode(ticketOrReceipt) {
  return typeof ticketOrReceipt?.details?.error === "string"
    ? ticketOrReceipt.details.error.slice(0, 120)
    : "ExpoPushError";
}
