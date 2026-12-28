import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runConnector } from "@/lib/integrations/orchestrator";
import { authenticateScheduler } from "@/lib/scheduler-auth";
import type { SyncConnector } from "@/lib/types/database";

export const dynamic = "force-dynamic";
// A Drive run may read files for up to 40 seconds.
export const maxDuration = 60;

const VALID: SyncConnector[] = ["gcal", "gmail", "gdrive"];

/**
 * POST /api/sync/:connector
 * Runs a connector sync for a user. Two auth paths:
 *   1. n8n / scheduler — `x-n8n-secret` header + `{ userId }` in the body.
 *   2. Interactive "Sync now" — the signed-in user's session (own data only).
 */
export async function POST(
  request: Request,
  { params }: { params: { connector: string } },
) {
  const connector = params.connector as SyncConnector;
  if (!VALID.includes(connector)) {
    return NextResponse.json(
      { ok: false, error: "Unknown connector." },
      { status: 404 },
    );
  }

  // ── Resolve the target user ──────────────────────────────────────
  let userId: string;
  const scheduler = await authenticateScheduler(request);
  if (scheduler.kind === "error") {
    return NextResponse.json(
      { ok: false, error: scheduler.error },
      { status: scheduler.status },
    );
  }
  if (scheduler.kind === "ok") {
    userId = scheduler.userId;
  } else {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { ok: false, error: "Not authenticated." },
        { status: 401 },
      );
    }
    userId = user.id;
  }

  // ── Run ──────────────────────────────────────────────────────────
  try {
    const result = await runConnector(connector, userId);
    return NextResponse.json({ ok: true, connector, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
