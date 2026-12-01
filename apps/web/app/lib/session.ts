// apps/web/app/lib/session.ts
import { auth } from "./auth-server";

// Resolve the signed-in user's id from the request's session cookie.
// Route handlers must use this instead of trusting a userId from the client.
export async function getSessionUserId(req: Request): Promise<string | null> {
  const session = await auth.api.getSession({ headers: req.headers });
  return session?.user.id ?? null;
}
