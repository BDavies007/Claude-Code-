import { createClient } from "@/lib/supabase/server";
import { embeddingModel, embedTexts } from "@/lib/embeddings";
import type { DocumentMatch } from "@/lib/types/database";

/** Drops passages with next to nothing in common with the query. A guess: tune on real files. */
const MIN_SCORE = 0.15;

export interface DocumentSearch {
  matches: DocumentMatch[];
  /** "words" when embeddings are switched off or unavailable. */
  mode: "meaning" | "words";
  error: string | null;
}

/** Search the signed-in user's documents by meaning, else by words. */
export async function searchDocuments(query: string): Promise<DocumentSearch> {
  const supabase = createClient();
  const text = query.slice(0, 1000);
  const model = embeddingModel();

  if (model) {
    const vector = await embedTexts([text])
      .then((v) => v[0])
      .catch(() => null);
    if (vector) {
      const { data, error } = await supabase.rpc("search_documents_by_meaning", {
        query_embedding: JSON.stringify(vector),
        query_model: model,
      });
      return {
        matches: (data ?? []).filter((m) => m.score >= MIN_SCORE),
        mode: "meaning",
        error: error?.message ?? null,
      };
    }
  }

  const { data, error } = await supabase.rpc("search_documents_by_words", {
    query_text: text,
  });
  return { matches: data ?? [], mode: "words", error: error?.message ?? null };
}
