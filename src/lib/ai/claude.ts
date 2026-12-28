import Anthropic from "@anthropic-ai/sdk";

/** Shared Claude client. Reads ANTHROPIC_API_KEY from the environment. */
export function anthropic(): Anthropic {
  return new Anthropic({ timeout: 55_000, maxRetries: 1 });
}

/**
 * Settings used on every Claude call. If a safety check declines a request, the
 * API retries it on Anthropic's recommended fallback model.
 */
export function claudeDefaults() {
  return {
    model: process.env.ANTHROPIC_MODEL || "claude-opus-5-6",
    betas: ["server-side-fallback-2026-07-01" as const],
    fallbacks: "default" as const,
    output_config: { effort: "medium" as const },
  };
}

/** The text of a finished reply. Throws if Claude stopped before finishing. */
export function finalText(message: Anthropic.Beta.BetaMessage): string {
  if (message.stop_reason !== "end_turn") {
    throw new Error(`Claude stopped early (${message.stop_reason})`);
  }
  return message.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim();
}
