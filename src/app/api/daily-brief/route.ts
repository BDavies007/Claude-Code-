import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { generateAndSaveBrief } from "@/lib/ai/generate-brief";
import { authenticateScheduler } from "@/lib/scheduler-auth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/daily-brief
 * Generates (or regenerates) today's brief and saves it. Called by the
 * signed-in user, or by the scheduler with `x-n8n-secret` and `{ userId }`.
 */
export async function POST(request: Request) {
  const scheduler = await authenticateScheduler(request);
  if (scheduler.kind === "error") {
    return NextResponse.json(
      { ok: false, error: scheduler.error },
      { status: scheduler.status },
    );
  }

  try {
    let brief;
    if (scheduler.kind === "ok") {
      brief = await generateAndSaveBrief(createServiceClient(), scheduler.userId);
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
      brief = await generateAndSaveBrief(supabase, user.id);
    }
    revalidatePath("/daily-brief");
    revalidatePath("/dashboard");
    return NextResponse.json({ ok: true, brief });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to generate brief.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
