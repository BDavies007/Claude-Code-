import { beforeEach, describe, expect, it, vi } from "vitest";

const googleGet = vi.fn();
vi.mock("./client", () => ({
  getGoogleAccessToken: async () => "token",
  googleGet: (...args: unknown[]) => googleGet(...args),
}));

/** Minimal chainable stand-in for the Supabase client: no links, all writes work. */
const writes: Array<{ table: string; op: string }> = [];
let failOn: string | null = null;
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      let op = "select";
      const result = () =>
        failOn === `${table}.${op}`
          ? { data: null, error: { message: "write refused" } }
          : { data: op === "select" ? null : { id: "row-1" }, error: null };
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => result(),
        single: async () => result(),
        then: (ok: any, no: any) => Promise.resolve(result()).then(ok, no),
      };
      for (const name of ["insert", "update", "delete"]) {
        chain[name] = () => {
          op = name;
          writes.push({ table, op });
          return chain;
        };
      }
      return chain;
    },
  }),
}));

import { calendarConnector } from "./calendar";

const event = {
  id: "ev1",
  summary: "Planning",
  start: { dateTime: "2026-07-04T09:00:00Z" },
};

describe("calendar sync", () => {
  beforeEach(() => {
    googleGet.mockReset();
    writes.length = 0;
    failOn = null;
  });

  it("does a full resync in the same run when the sync token has expired", async () => {
    googleGet
      .mockResolvedValueOnce({ status: 410, json: null })
      .mockResolvedValueOnce({ status: 200, json: { items: [event], nextPageToken: "p2" } })
      .mockResolvedValueOnce({ status: 200, json: { items: [], nextSyncToken: "fresh" } });

    const result = await calendarConnector.sync({ userId: "u1", cursor: "stale" });

    expect(result).toEqual({ cursor: "fresh", upserts: 1 });
    const urls = googleGet.mock.calls.map((c) => String(c[1]));
    expect(urls[0]).toContain("syncToken=stale");
    expect(urls[1]).toContain("timeMin=");
    expect(urls[1]).not.toContain("syncToken");
    // Google withholds nextSyncToken from ordered queries.
    expect(urls[1]).not.toContain("orderBy");
  });

  it("removes the meeting and reports the error if its link can't be saved", async () => {
    failOn = "external_links.insert";
    googleGet.mockResolvedValueOnce({ status: 200, json: { items: [event] } });

    await expect(
      calendarConnector.sync({ userId: "u1", cursor: null }),
    ).rejects.toThrow("write refused");
    expect(writes.at(-1)).toEqual({ table: "meetings", op: "delete" });
  });
});
