// apps/web/app/lib/service-auth.ts
import { NextRequest, NextResponse } from "next/server";
import { verifyServiceToken } from "./auth";

/** Returns a 401 response if the LMS service token is missing or invalid, otherwise null. */
export function serviceTokenError(req: NextRequest): NextResponse | null {
  try {
    verifyServiceToken(req);
    return null;
  } catch (err) {
    if ((err as { status?: unknown })?.status === 401) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    throw err;
  }
}
