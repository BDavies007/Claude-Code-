import { createServiceClient } from "@/lib/supabase/service";
import { fetchWithRetry } from "@/lib/http";
import { chunkText, cleanText, MAX_CHUNKS } from "@/lib/embeddings/chunk";
import { embeddingModel, embedTexts } from "@/lib/embeddings";
import type { Connector, HealthResult, SyncContext, SyncResult } from "../types";
import {
  FOLDER_MIME,
  planRead,
  type DriveFile,
} from "../normalize/drive";
import { getGoogleAccessToken } from "./client";

const FILES = "https://www.googleapis.com/drive/v3/files";
/** Stop starting new files after this long; the next run carries on. */
const TIME_BUDGET_MS = 40_000;
const PARENTS_PER_QUERY = 20;
const DB_PAGE = 1000;

type ServiceClient = ReturnType<typeof createServiceClient>;

interface KnownDocument {
  drive_file_id: string | null;
  title: string;
  source_modified_at: string | null;
  embedding_model: string | null;
}

/**
 * Google Drive → Documents, read-only and limited to one chosen folder.
 *
 * Each run lists the folder tree (metadata only) and compares it with what is
 * stored: new or edited files are read and embedded, files that left the
 * folder are removed. Comparing the full listing needs no change cursor and
 * also catches moves and lost access.
 */
export const driveConnector: Connector = {
  key: "gdrive",

  async healthCheck(userId: string): Promise<HealthResult> {
    try {
      const token = await getGoogleAccessToken(userId);
      const folderId = await getFolderId(createServiceClient(), userId);
      await getDriveFolder(token, folderId);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : "error" };
    }
  },

  async sync(ctx: SyncContext): Promise<SyncResult> {
    const startedAt = Date.now();
    const svc = createServiceClient();
    const folderId = await getFolderId(svc, ctx.userId);
    const token = await getGoogleAccessToken(ctx.userId);
    // Fails if the folder is gone, before anything could be removed.
    await getDriveFolder(token, folderId);

    const files = await listTree(token, folderId);
    const known = await loadKnown(svc, ctx.userId);

    const seen = new Set(files.map((f) => f.id));
    const gone = Array.from(known.keys()).filter((id) => !seen.has(id));
    if (gone.length) {
      const { error } = await svc.rpc("remove_drive_documents", {
        p_user_id: ctx.userId,
        p_file_ids: gone,
      });
      if (error) throw new Error(error.message);
    }

    const model = embeddingModel();
    const changed = files.filter((f) => needsIndexing(f, known.get(f.id), model));

    let upserts = 0;
    let failed = 0;
    let firstError = "";
    let attempted = 0;
    for (const file of changed) {
      if (attempted > 0 && Date.now() - startedAt > TIME_BUDGET_MS) break;
      attempted++;
      try {
        await indexFile(svc, ctx.userId, token, file, model);
        upserts++;
      } catch (err) {
        // One bad file must not block the rest. It is retried next run.
        failed++;
        firstError ||= err instanceof Error ? err.message : "error";
        // Nothing is getting through, e.g. a rejected API key: stop early.
        if (!upserts && failed >= 5) break;
      }
    }
    if (failed && !upserts) {
      throw new Error(`Couldn't index ${failed} Drive file(s): ${firstError}`);
    }

    return { cursor: null, upserts, remaining: changed.length - upserts };
  },
};

function needsIndexing(
  file: DriveFile,
  doc: KnownDocument | undefined,
  model: string | null,
): boolean {
  if (!doc) return true;
  const sameTime =
    new Date(doc.source_modified_at ?? 0).getTime() ===
    new Date(file.modifiedTime ?? 0).getTime();
  if (!sameTime || doc.title !== titleOf(file)) return true;
  // Embed older rows once a key is added, and again if the model changes.
  return model !== null && doc.embedding_model !== model;
}

function titleOf(file: DriveFile): string {
  return cleanText(file.name ?? "") || "(untitled file)";
}

async function indexFile(
  svc: ServiceClient,
  userId: string,
  token: string,
  file: DriveFile,
  model: string | null,
): Promise<void> {
  const { text, note: readNote } = await readFile(token, file);
  const title = titleOf(file);
  const all = chunkText(text);
  const body = all.slice(0, MAX_CHUNKS);
  const note =
    all.length > MAX_CHUNKS
      ? "Only the first part of this long file is searchable."
      : readNote;

  // The title leads every passage, so a file is findable by name and each
  // passage keeps its context.
  const passages = body.length ? body.map((c) => `${title}\n\n${c}`) : [title];
  const embeddings = model ? await embedTexts(passages) : null;

  const { error } = await svc.rpc("save_drive_document", {
    p_user_id: userId,
    p_file: {
      id: file.id,
      title,
      mime_type: file.mimeType,
      web_url: file.webViewLink ?? null,
      modified_at: file.modifiedTime ?? null,
      content: text || null,
      note,
    },
    p_chunks: passages.map((content, i) => ({
      content,
      embedding: embeddings ? JSON.stringify(embeddings[i]) : null,
    })),
    p_model: model,
  });
  if (error) throw new Error(error.message);
}

/** Get a file's text. Unreadable files return an empty text and a note. */
async function readFile(
  token: string,
  file: DriveFile,
): Promise<{ text: string; note: string | null }> {
  const plan = planRead(file);
  if (plan.kind === "title-only") return { text: "", note: plan.note };

  const url =
    plan.kind === "export"
      ? `${FILES}/${file.id}/export?mimeType=${encodeURIComponent(plan.as)}`
      : `${FILES}/${file.id}?alt=media&supportsAllDrives=true`;
  const res = await driveFetch(token, url);
  if (res.status === 403) {
    // Export over 10 MB, or the owner has blocked downloads. Rate limits also
    // arrive as 403, and those must be retried rather than recorded.
    const reason = await errorReason(res);
    if (/exportSizeLimitExceeded|cannotDownload|cannotExport/i.test(reason)) {
      return { text: "", note: "Google wouldn't allow this file to be read." };
    }
    throw new Error(`Drive API error 403 ${reason}`.trim());
  }
  if (!res.ok) throw new Error(`Drive API error ${res.status}`);

  if (plan.kind === "export" || plan.kind === "text") {
    return { text: cleanText(await res.text()), note: null };
  }

  const bytes = await res.arrayBuffer();
  let text: string;
  try {
    if (plan.kind === "pdf") {
      const { extractText } = await import("unpdf");
      const pdf = await extractText(new Uint8Array(bytes), { mergePages: true });
      text = pdf.text;
    } else {
      const mammoth = await import("mammoth");
      const doc = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      text = doc.value;
    }
  } catch {
    return { text: "", note: "This file is damaged or password-protected." };
  }
  text = cleanText(text);
  return {
    text,
    note: text ? null : "No text found. It may be a scan.",
  };
}

/** List every file under a folder, including subfolders. */
async function listTree(token: string, rootId: string): Promise<DriveFile[]> {
  const files = new Map<string, DriveFile>();
  const visited = new Set([rootId]);
  let level = [rootId];

  while (level.length) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += PARENTS_PER_QUERY) {
      const parents = level
        .slice(i, i + PARENTS_PER_QUERY)
        .map((id) => `'${id}' in parents`)
        .join(" or ");
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({
          q: `(${parents}) and trashed = false`,
          fields:
            "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,size)",
          pageSize: "1000",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        });
        if (pageToken) params.set("pageToken", pageToken);
        const res = await driveFetch(token, `${FILES}?${params}`);
        // A partial listing would look like deleted files, so never continue.
        if (!res.ok) throw new Error(`Drive API error ${res.status}`);
        const json = (await res.json()) as {
          files?: DriveFile[];
          nextPageToken?: string;
        };
        for (const f of json.files ?? []) {
          if (f.mimeType !== FOLDER_MIME) files.set(f.id, f);
          else if (!visited.has(f.id)) {
            visited.add(f.id);
            next.push(f.id);
          }
        }
        pageToken = json.nextPageToken;
      } while (pageToken);
    }
    level = next;
  }
  return Array.from(files.values());
}

/** Look up a folder; throws a readable error if it can't be used. */
export async function getDriveFolder(
  token: string,
  folderId: string,
): Promise<{ id: string; name: string }> {
  const res = await driveFetch(
    token,
    `${FILES}/${folderId}?fields=id,name,mimeType,trashed&supportsAllDrives=true`,
  );
  if (res.status === 404) {
    throw new Error("Can't find that Drive folder with the connected account.");
  }
  if (res.status === 403) {
    throw new Error(
      "Google refused access to Drive. Disconnect and reconnect Google in Settings.",
    );
  }
  if (!res.ok) throw new Error(`Drive API error ${res.status}`);
  const f = await res.json();
  if (f.mimeType !== FOLDER_MIME || f.trashed) {
    throw new Error("That Drive link isn't a folder in use.");
  }
  return { id: f.id, name: f.name };
}

async function getFolderId(svc: ServiceClient, userId: string): Promise<string> {
  const { data, error } = await svc
    .from("sync_state")
    .select("config")
    .eq("user_id", userId)
    .eq("connector", "gdrive")
    .maybeSingle();
  if (error) throw new Error(error.message);
  const folderId = data?.config?.folderId;
  if (!folderId) throw new Error("Choose a Drive folder in Settings first.");
  return folderId;
}

/** Load stored Drive documents, in pages because the API caps rows. */
async function loadKnown(
  svc: ServiceClient,
  userId: string,
): Promise<Map<string, KnownDocument>> {
  const known = new Map<string, KnownDocument>();
  for (let from = 0; ; from += DB_PAGE) {
    const { data, error } = await svc
      .from("documents")
      .select("drive_file_id, title, source_modified_at, embedding_model")
      .eq("user_id", userId)
      .eq("source", "gdrive")
      .order("id")
      .range(from, from + DB_PAGE - 1);
    if (error) throw new Error(error.message);
    for (const d of data) if (d.drive_file_id) known.set(d.drive_file_id, d);
    if (data.length < DB_PAGE) return known;
  }
}

function driveFetch(token: string, url: string): Promise<Response> {
  return fetchWithRetry(url, { headers: { authorization: `Bearer ${token}` } });
}

async function errorReason(res: Response): Promise<string> {
  const json = await res.json().catch(() => null);
  return json?.error?.errors?.[0]?.reason ?? "";
}
