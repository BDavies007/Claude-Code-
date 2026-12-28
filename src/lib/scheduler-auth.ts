import crypto from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export type SchedulerAuth =
  | { kind: "none" }
  | { kind: "ok"; userId: string }
  | { kind: "error"; status: 400 | 401; error: string };

/**
 * Authenticate a scheduler (n8n) call: `x-n8n-secret` header plus the user it
 * acts for as `{ userId }` in the JSON body. Returns `none` when no secret was
 * sent, so the caller can fall back to the signed-in session.
 */
export async function authenticateScheduler(
  request: Request,
): Promise<SchedulerAuth> {
  const secret = request.headers.get("x-n8n-secret");
  if (!secret) return { kind: "none" };

  const expected = process.env.N8N_WEBHOOK_SECRET;
  if (!expected || !safeEqual(secret, expected)) {
    return { kind: "error", status: 401, error: "Invalid scheduler secret." };
  }
  const body = await request.json().catch(() => null);
  const userId = body?.userId;
  if (typeof userId !== "string" || !UUID.test(userId)) {
    return {
      kind: "error",
      status: 400,
      error: "A valid userId is required for scheduled calls.",
    };
  }
  return { kind: "ok", userId };
}
