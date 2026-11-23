import crypto from "node:crypto";

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is
// set in the project. Any other scheduler must send the same header.
export function isAuthorizedCronRequest(request) {
  const expected = Buffer.from(process.env.CRON_SECRET || "");
  const supplied = Buffer.from(
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || ""
  );
  return expected.length >= 16
    && expected.length === supplied.length
    && crypto.timingSafeEqual(supplied, expected);
}
