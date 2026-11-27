import { connection } from "next/server";
import { apiNoStoreResponse } from "@/lib/apiUtils";

// Liveness for the container health check (Coolify, Docker): answers while
// the server can serve requests. It deliberately ignores the database and
// configuration, which /api/health reports as readiness; restarting the
// container would not fix either.
export async function GET() {
  await connection();
  return apiNoStoreResponse({ status: "ok" });
}
