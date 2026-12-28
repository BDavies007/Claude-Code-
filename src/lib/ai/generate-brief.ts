import type { SupabaseClient } from "@supabase/supabase-js";
import { generateDailyBrief } from "@/lib/ai";
import type { BriefResult } from "@/lib/ai/types";
import { todayISO } from "@/lib/dates";
import type { Database } from "@/lib/types/database";

/**
 * Gather today's context for a user, generate a brief via the configured AI
 * provider (or the local fallback), and save it as today's `daily_briefs` row.
 *
 * `supabase` may be the service client (scheduled runs), which bypasses RLS, so
 * every query filters by `user_id` itself.
 */
export async function generateAndSaveBrief(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<BriefResult & { brief_date: string }> {
  const today = todayISO();

  const [profile, tasks, meetings, risks, opportunities, decisions] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("full_name, company_name")
        .eq("id", userId)
        .maybeSingle(),
      supabase.from("tasks").select("*").eq("user_id", userId).neq("status", "done"),
      supabase
        .from("meetings")
        .select("*")
        .eq("user_id", userId)
        .neq("status", "cancelled")
        .gte("starts_at", new Date().toISOString())
        .order("starts_at", { ascending: true }),
      supabase.from("risks").select("*").eq("user_id", userId).eq("is_open", true),
      supabase.from("opportunities").select("*").eq("user_id", userId),
      supabase
        .from("decisions")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  const result = await generateDailyBrief({
    fullName: profile.data?.full_name ?? "there",
    companyName: profile.data?.company_name ?? "your company",
    date: today,
    tasks: tasks.data ?? [],
    meetings: meetings.data ?? [],
    risks: risks.data ?? [],
    opportunities: opportunities.data ?? [],
    decisions: decisions.data ?? [],
  });

  const { error } = await supabase.from("daily_briefs").upsert(
    {
      user_id: userId,
      brief_date: today,
      headline: result.headline,
      summary: result.summary,
      highlights: result.highlights,
    },
    { onConflict: "user_id,brief_date" },
  );
  if (error) throw new Error(error.message);

  return { ...result, brief_date: today };
}
