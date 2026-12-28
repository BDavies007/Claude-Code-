import crypto from "node:crypto";
import { safeEqual } from "@/lib/scheduler-auth";

/** Short-lived, httpOnly cookie that ties an OAuth callback to its request. */
export const OAUTH_STATE_COOKIE = "google_oauth_state";

export function newOAuthState(userId: string): { state: string; cookie: string } {
  const state = crypto.randomBytes(32).toString("base64url");
  return { state, cookie: `${state}:${userId}` };
}

/** Both the returned state and the signed-in user must match the cookie. */
export function verifyOAuthState(
  state: string | null,
  cookie: string | undefined,
  userId: string,
): boolean {
  if (!state || !cookie) return false;
  return safeEqual(`${state}:${userId}`, cookie);
}
