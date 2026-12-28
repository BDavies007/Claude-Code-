"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Send, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { undoReply } from "@/lib/actions/life";
import type { Change } from "@/lib/life/recorder";
import { cn } from "@/lib/utils";

export interface Message {
  id: string;
  role: "user" | "assistant";
  body: string;
  changes: Array<Pick<Change, "label" | "undone">>;
}

const STARTERS = [
  "Here's who I want to be and what I want to work on…",
  "I ran 5 km today in…",
  "How am I doing this week?",
];

export function Conversation({ messages, enabled }: { messages: Message[]; enabled: boolean }) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [sent, setSent] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const end = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLTextAreaElement>(null);

  // New messages from the server replace the one shown while waiting.
  React.useEffect(() => {
    setSent(null);
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);
  React.useEffect(() => {
    if (sent) end.current?.scrollIntoView({ block: "end" });
  }, [sent]);

  async function send() {
    const message = text.trim();
    if (!message || sent || !enabled) return;
    setSent(message);
    setText("");
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "That didn't go through. Please try again.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't go through.");
      setText(message);
      setSent(null);
    }
    router.refresh();
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-8rem)] max-w-3xl flex-col">
      <div className="flex-1 space-y-4 pb-6" aria-live="polite">
        {!messages.length && !sent && (
          <div className="pt-8">
            <h2 className="text-xl font-semibold">What&apos;s on your mind?</h2>
            <p className="mt-2 max-w-prose text-sm text-muted-foreground">
              Say what you want to achieve, or how today went. Goals, measures and
              entries are recorded as you talk, and you can undo any of them.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <Button
                  key={s}
                  variant="outline"
                  size="sm"
                  disabled={!enabled}
                  onClick={() => {
                    setText(s.replace("…", " "));
                    input.current?.focus();
                  }}
                >
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
        {sent && (
          <>
            <Bubble message={{ id: "sent", role: "user", body: sent, changes: [] }} />
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Thinking and recording…
            </p>
          </>
        )}
        <div ref={end} className="scroll-mb-40" />
      </div>

      <form
        className="sticky bottom-0 -mx-1 bg-background/95 px-1 pb-2 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {!enabled && (
          <p className="mb-2 text-sm text-amber-400">
            Talking starts once an Anthropic API key is added. Until then, use the
            forms under Journey.
          </p>
        )}
        {error && (
          <p role="alert" className="mb-2 text-sm text-red-400">
            {error}
          </p>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            ref={input}
            aria-label="Your message"
            className="min-h-[3.25rem] resize-none"
            rows={2}
            maxLength={8000}
            value={text}
            disabled={!enabled}
            placeholder="Tell me a goal, or how today went"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={!enabled || !!sent || !text.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

function Bubble({ message }: { message: Message }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const mine = message.role === "user";
  const canUndo = message.changes.some((c) => !c.undone);

  async function undo() {
    setBusy(true);
    setError(null);
    const result = await undoReply(message.id);
    if (result.error) setError(result.error);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className={cn("flex", mine && "justify-end")}>
      <div className={cn("max-w-[85%]", mine && "rounded-2xl bg-electric-500/20 px-4 py-2.5")}>
        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
          {message.body}
        </p>
        {message.changes.length > 0 && (
          <div className="mt-2 rounded-lg border border-border bg-card/60 px-3 py-2">
            <ul className="space-y-1">
              {message.changes.map((c, i) => (
                <li
                  key={i}
                  className={cn(
                    "flex items-start gap-2 text-sm text-muted-foreground",
                    c.undone && "line-through opacity-60",
                  )}
                >
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="min-w-0 break-words">{c.label}</span>
                </li>
              ))}
            </ul>
            {canUndo ? (
              <Button variant="ghost" size="sm" className="-ml-2 mt-1" onClick={undo} disabled={busy}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                Undo
              </Button>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">Undone</p>
            )}
            {error && <p role="alert" className="mt-1 text-xs text-red-400">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
