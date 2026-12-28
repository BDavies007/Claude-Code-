import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Runs the real connector and the real SQL migrations against an in-process
 * Postgres with pgvector. Only Google and OpenAI are stood in for.
 */
const USER = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";
const FOLDER = "application/vnd.google-apps.folder";
const GDOC = "application/vnd.google-apps.document";

let db: PGlite;

/** The few Supabase calls the code under test makes, sent to PGlite. */
const client = {
  async rpc(fn: string, args: Record<string, unknown>) {
    const names = Object.keys(args);
    const values = names.map((n) =>
      n === "p_file" || n === "p_chunks" ? JSON.stringify(args[n]) : args[n],
    );
    const list = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
    try {
      const { rows } = await db.query(`select * from public.${fn}(${list})`, values);
      return { data: rows, error: null };
    } catch (err) {
      return { data: null, error: { message: (err as Error).message } };
    }
  },
  from(table: string) {
    const where: string[] = [];
    const values: unknown[] = [];
    let columns = "*";
    const run = async (tail: string) =>
      (
        await db.query(
          `select ${columns} from public.${table} where ${where.join(" and ")} ${tail}`,
          values,
        )
      ).rows;
    const q = {
      select: (c: string) => ((columns = c), q),
      eq: (c: string, v: unknown) => {
        values.push(v);
        where.push(`${c} = $${values.length}`);
        return q;
      },
      order: () => q,
      range: async (a: number, b: number) => ({
        data: await run(`order by id limit ${b - a + 1} offset ${a}`),
        error: null,
      }),
      maybeSingle: async () => ({ data: (await run(""))[0] ?? null, error: null }),
    };
    return q;
  },
};

vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
vi.mock("./client", () => ({ getGoogleAccessToken: async () => "token" }));

import { searchDocuments } from "@/lib/data/documents";
import { driveConnector } from "./drive";

interface StandInFile {
  id: string;
  name: string;
  mimeType: string;
  parent: string;
  modifiedTime: string;
  body?: string;
}
let drive: StandInFile[];
let listStatus: number;
let openAiStatus: number;
let embedCalls: number;

/** Stand-in meaning: texts about the same topic point the same way. */
const TOPICS = [/solar|sunlight|panel/i, /holiday|beach|vacation/i, /payroll|salary/i];
const embed = (text: string) =>
  Array.from({ length: 1536 }, (_, i) =>
    TOPICS[i] ? (TOPICS[i].test(text) ? 1 : 0.01) : 0,
  );

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

async function fakeFetch(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input);
  if (url.hostname === "api.openai.com") {
    embedCalls++;
    if (openAiStatus !== 200) return json({}, openAiStatus);
    const { input: texts } = JSON.parse(String(init?.body));
    return json({
      data: texts.map((t: string, index: number) => ({ index, embedding: embed(t) })),
    });
  }
  const path = url.pathname.replace("/drive/v3/files", "");
  if (path === "") {
    if (listStatus !== 200) return json({}, listStatus);
    const parents = Array.from(
      url.searchParams.get("q")!.matchAll(/'([^']+)' in parents/g),
      (m) => m[1],
    );
    const all = drive.filter((f) => parents.includes(f.parent));
    // Two per page, to exercise paging.
    const at = Number(url.searchParams.get("pageToken") ?? 0);
    return json({
      files: all.slice(at, at + 2).map((f) => ({
        ...f,
        webViewLink: `https://drive.example/${f.id}`,
      })),
      nextPageToken: at + 2 < all.length ? String(at + 2) : undefined,
    });
  }
  const [, id, action] = path.split("/");
  if (id === "root-folder" && !url.searchParams.has("alt")) {
    return json({ id, name: "Root", mimeType: FOLDER, trashed: false });
  }
  const file = drive.find((f) => f.id === id);
  if (!file || file.body === undefined) return json({}, 404);
  expect(action === "export").toBe(file.mimeType === GDOC);
  return new Response(file.body);
}

const sync = () => driveConnector.sync({ userId: USER, cursor: null });
const titles = async () =>
  (
    await db.query<{ title: string }>("select title from documents order by title")
  ).rows.map((r) => r.title);

beforeAll(async () => {
  db = await PGlite.create({ extensions: { vector } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  `);
  for (const file of ["0001_init", "0002_integrations", "0010_drive_search"]) {
    const sql = readFileSync(`supabase/migrations/${file}.sql`, "utf8");
    // PGlite has no pgcrypto; gen_random_uuid() is built in.
    await db.exec(sql.replace(/create extension if not exists "pgcrypto";/, ""));
  }
  await db.query("insert into auth.users (id) values ($1), ($2)", [USER, OTHER]);
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.stubEnv("EMBEDDINGS_MODEL", "");
  listStatus = openAiStatus = 200;
  embedCalls = 0;
  const modifiedTime = "2026-12-01T10:00:00.000Z";
  drive = [
    { id: "sub", name: "Sub", mimeType: FOLDER, parent: "root-folder", modifiedTime },
    { id: "roof", name: "Roof survey", mimeType: GDOC, parent: "root-folder", modifiedTime, body: "The panels face south." },
    { id: "pay", name: "Pay run", mimeType: "text/plain", parent: "root-folder", modifiedTime, body: "Salary list for March." },
    { id: "trip", name: "Trip", mimeType: GDOC, parent: "sub", modifiedTime, body: "Two weeks at the beach." },
    { id: "logo", name: "Logo", mimeType: "image/png", parent: "sub", modifiedTime },
  ];
  await db.exec(`
    set test.uid = '${USER}';
    delete from documents; delete from external_links; delete from sync_state;
    insert into sync_state (user_id, connector, config)
      values ('${USER}', 'gdrive', '{"folderId":"root-folder"}');
  `);
});

describe("Drive sync", () => {
  it("brings files, including subfolders, into Documents with their source", async () => {
    expect(await sync()).toMatchObject({ upserts: 4, remaining: 0 });
    expect(await titles()).toEqual(["Logo", "Pay run", "Roof survey", "Trip"]);
    const { rows } = await db.query(
      "select source, web_url, content from documents where drive_file_id = 'roof'",
    );
    expect(rows[0]).toEqual({
      source: "gdrive",
      web_url: "https://drive.example/roof",
      content: "The panels face south.",
    });
  });

  it("does no work when nothing changed, and replaces edited files", async () => {
    await sync();
    embedCalls = 0;
    expect(await sync()).toMatchObject({ upserts: 0, remaining: 0 });
    expect(embedCalls).toBe(0);

    const roof = drive.find((f) => f.id === "roof")!;
    roof.body = "Now about payroll.";
    roof.modifiedTime = "2026-12-02T10:00:00.000Z";
    expect(await sync()).toMatchObject({ upserts: 1 });
    const { rows } = await db.query(
      `select c.content from document_chunks c join documents d on d.id = c.document_id
       where d.drive_file_id = 'roof'`,
    );
    expect(rows).toEqual([{ content: "Roof survey\n\nNow about payroll." }]);
  });

  it("removes files that left the folder", async () => {
    await sync();
    drive = drive.filter((f) => f.id !== "pay");
    await sync();
    expect(await titles()).toEqual(["Logo", "Roof survey", "Trip"]);
    const { rows } = await db.query("select * from external_links where external_id = 'pay'");
    expect(rows).toEqual([]);
  });

  it("removes nothing when Google's listing fails", async () => {
    await sync();
    listStatus = 403;
    await expect(sync()).rejects.toThrow("Drive API error 403");
    expect(await titles()).toHaveLength(4);
  });

  it("skips an unreadable file, keeps the rest, and retries it later", async () => {
    const roof = drive.find((f) => f.id === "roof")!;
    delete roof.body;
    expect(await sync()).toMatchObject({ upserts: 3, remaining: 1 });
    roof.body = "Back again.";
    expect(await sync()).toMatchObject({ upserts: 1, remaining: 0 });
  });

  it("asks for a folder before reading anything", async () => {
    await db.exec("update sync_state set config = '{}'");
    await expect(sync()).rejects.toThrow("Choose a Drive folder");
  });
});

describe("search", () => {
  it("finds a file by meaning, using none of its words", async () => {
    await sync();
    const found = await searchDocuments("vacation");
    expect(found).toMatchObject({ mode: "meaning", error: null });
    expect(found.matches[0]).toMatchObject({ title: "Trip", source: "gdrive" });
    expect(found.matches.every((m) => m.score >= 0.15)).toBe(true);
  });

  it("never returns another user's files", async () => {
    await sync();
    await db.exec(`set test.uid = '${OTHER}'`);
    expect((await searchDocuments("vacation")).matches).toEqual([]);
  });

  it("matches words without a key, then embeds once a key is added", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    await sync();
    expect(embedCalls).toBe(0);
    const found = await searchDocuments("panels");
    expect(found).toMatchObject({ mode: "words", error: null });
    expect(found.matches.map((m) => m.title)).toEqual(["Roof survey"]);

    vi.stubEnv("OPENAI_API_KEY", "test");
    expect(await sync()).toMatchObject({ upserts: 4 });
    expect((await searchDocuments("sunlight")).matches[0].title).toBe("Roof survey");
  });

  it("falls back to words when OpenAI refuses", async () => {
    await sync();
    openAiStatus = 401;
    expect(await searchDocuments("beach")).toMatchObject({ mode: "words" });
  });
});
