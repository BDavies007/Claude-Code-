import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { reply } from "@/lib/life/assistant";
import { Recorder } from "@/lib/life/recorder";
import { loadLife, must } from "@/lib/life/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const HISTORY = 30;
const MAX_LENGTH = 8000;

const fail = (error: string, status: number) =>
  NextResponse.json({ ok: false, error }, { status });

/** POST /api/chat `{ message }`: talk to your life operating system. */
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Not authenticated.", 401);
  if (!process.env.ANTHROPIC_API_KEY) {
    return fail("Talking needs an ANTHROPIC_API_KEY, which isn't set yet.", 503);
  }

  const body = await request.json().catch(() => null);
  const text = typeof body?.message === "string" ? body.message.trim() : "";
  if (!text) return fail("Say something first.", 400);
  if (text.length > MAX_LENGTH) {
    return fail(`Keep each message under ${MAX_LENGTH} characters.`, 400);
  }

  try {
    must(
      await supabase
        .from("chat_messages")
        .insert({ user_id: user.id, role: "user", body: text })
        .select("id")
        .single(),
    );
    const [recent, life] = await Promise.all([
      supabase
        .from("chat_messages")
        .select("role, body")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(HISTORY),
      loadLife(supabase, user.id),
    ]);

    // Saved before Claude starts and updated after every write, so whatever is
    // recorded can always be seen and undone, even if this request is cut off.
    const answer = must(
      await supabase
        .from("chat_messages")
        .insert({
          user_id: user.id,
          role: "assistant",
          body: "I was cut off before I could finish replying.",
        })
        .select("id")
        .single(),
    );
    const save = async (fields: { body?: string; changes?: unknown }) => {
      must(
        await supabase
          .from("chat_messages")
          .update(fields)
          .eq("id", answer.id)
          .select("id")
          .single(),
      );
    };
    const recorder = new Recorder(supabase, user.id, (changes) => save({ changes }));

    let message: string;
    let ok = true;
    try {
      message = await reply(recorder, life, must(recent).reverse());
    } catch (err) {
      ok = false;
      console.error("[chat]", err);
      message = `${explain(err)} ${
        recorder.changes.length
          ? "What's listed below was saved first."
          : "Nothing was recorded, so please say it again."
      }`;
    }
    await save({ body: message });
    return NextResponse.json({ ok });
  } catch (err) {
    console.error("[chat]", err);
    return fail("Your message couldn't be saved. Please try again.", 500);
  }
}

function explain(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return "Claude didn't accept the API key, so check it in the app's settings.";
  }
  if (err instanceof Anthropic.RateLimitError) {
    return "Claude is over its usage limit at the moment.";
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return "I couldn't reach Claude just now.";
  }
  return "Something went wrong before I could finish.";
}
