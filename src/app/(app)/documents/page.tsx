import { FileText, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { searchDocuments } from "@/lib/data/documents";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

interface Item {
  id: string;
  title: string;
  web_url: string | null;
  source: string | null;
  source_modified_at: string | null;
  detail?: string | null;
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: { q?: string | string[] };
}) {
  const raw = searchParams.q;
  const query = ((Array.isArray(raw) ? raw[0] : raw) ?? "").trim();
  const search = query ? await searchDocuments(query) : null;
  const recent = search ? null : await getRecentDocuments();

  const error = search ? search.error : recent!.error;
  const items: Item[] = search
    ? search.matches.map((m) => ({
        ...m,
        id: m.document_id,
        // Passages start with the title, which is already shown.
        detail: m.snippet.startsWith(m.title)
          ? m.snippet.slice(m.title.length).trim()
          : m.snippet,
      }))
    : recent!.items;

  return (
    <>
      <PageHeader
        title="Documents"
        description="Files from your chosen Google Drive folder."
      />

      <form className="mb-6 flex gap-2" role="search">
        <Input
          name="q"
          type="search"
          defaultValue={query}
          maxLength={1000}
          aria-label="Search documents"
          placeholder="Describe what you're looking for"
        />
        <Button type="submit">
          <Search className="h-4 w-4" /> Search
        </Button>
      </form>

      {search?.mode === "words" && (
        <p className="mb-4 text-sm text-muted-foreground">
          Matching exact words. Search by meaning needs a working OpenAI key.
        </p>
      )}

      {error ? (
        <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
          Couldn&apos;t load documents. Please try again.
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title={query ? "No matching documents" : "No documents yet"}
          description={
            query
              ? "Try describing it another way."
              : "Connect Google and choose a Drive folder in Settings, then sync."
          }
        />
      ) : (
        <ul className="space-y-3">
          {items.map((d) => (
            <li key={d.id}>
              <Card className="p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {d.web_url ? (
                    <a
                      href={d.web_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-w-0 break-words font-medium hover:underline"
                    >
                      {d.title}
                    </a>
                  ) : (
                    <span className="min-w-0 break-words font-medium">
                      {d.title}
                    </span>
                  )}
                  <Badge variant="neutral">
                    {d.source === "gdrive" ? "Google Drive" : "Added here"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    Edited {formatDate(d.source_modified_at)}
                  </span>
                </div>
                {d.detail && (
                  <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">
                    {d.detail}
                  </p>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {!query && items.length === PAGE_SIZE && (
        <p className="mt-4 text-sm text-muted-foreground">
          Showing the {PAGE_SIZE} most recently edited. Search to find older ones.
        </p>
      )}
    </>
  );
}

async function getRecentDocuments(): Promise<{
  items: Item[];
  error: string | null;
}> {
  const { data, error } = await createClient()
    .from("documents")
    .select("id, title, web_url, source, source_modified_at, index_note")
    .order("source_modified_at", { ascending: false, nullsFirst: false })
    .limit(PAGE_SIZE);
  return {
    items: (data ?? []).map((d) => ({ ...d, detail: d.index_note })),
    error: error?.message ?? null,
  };
}
