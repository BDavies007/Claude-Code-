import { fetchWithRetry } from "@/lib/http";

/** Must match the `vector(1536)` columns. */
export const EMBEDDING_DIMENSIONS = 1536;
/** Keeps a request well under OpenAI's 2048-input / 300k-token limits. */
const BATCH_SIZE = 100;

/** The configured embedding model, or null when embeddings are switched off. */
export function embeddingModel(): string | null {
  if (!process.env.OPENAI_API_KEY) return null;
  return process.env.EMBEDDINGS_MODEL || "text-embedding-3-small";
}

/** Embed texts with OpenAI, in order. Server-only. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const model = embeddingModel();
  if (!model) throw new Error("OPENAI_API_KEY is not configured.");

  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const input = texts.slice(i, i + BATCH_SIZE);
    const res = await fetchWithRetry("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({ model, input, dimensions: EMBEDDING_DIMENSIONS }),
    });
    if (!res.ok) throw new Error(`OpenAI embeddings error ${res.status}.`);
    const json = (await res.json()) as {
      data: { index: number; embedding: number[] }[];
    };
    const batch = [...json.data]
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);
    if (
      batch.length !== input.length ||
      batch.some((e) => e.length !== EMBEDDING_DIMENSIONS)
    ) {
      throw new Error("OpenAI returned embeddings of an unexpected shape.");
    }
    out.push(...batch);
  }
  return out;
}
