import { createClient } from "@/lib/supabase/server";
import { Conversation } from "@/components/life/conversation";
import type { Change } from "@/lib/life/recorder";
import { must } from "@/lib/life/store";

export const dynamic = "force-dynamic";

export default async function TalkPage() {
  const supabase = createClient();
  const rows = must(
    await supabase
      .from("chat_messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(60),
  );
  return (
    <Conversation
      enabled={Boolean(process.env.ANTHROPIC_API_KEY)}
      messages={rows.reverse().map((m) => ({
        id: m.id,
        role: m.role,
        body: m.body,
        changes: (m.changes as Change[]).map(({ label, undone }) => ({ label, undone })),
      }))}
    />
  );
}
