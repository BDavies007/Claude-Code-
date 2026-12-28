import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticateScheduler } from "./scheduler-auth";

const USER = "11111111-2222-4333-8444-555555555555";

function call(headers: Record<string, string>, body?: unknown) {
  return authenticateScheduler(
    new Request("http://localhost/api/daily-brief", {
      method: "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

describe("authenticateScheduler", () => {
  beforeEach(() => vi.stubEnv("N8N_WEBHOOK_SECRET", "s3cret"));
  afterEach(() => vi.unstubAllEnvs());

  it("accepts the right secret with a user id", async () => {
    expect(await call({ "x-n8n-secret": "s3cret" }, { userId: USER })).toEqual({
      kind: "ok",
      userId: USER,
    });
  });

  it("asks for a user id when it is missing or malformed", async () => {
    expect(await call({ "x-n8n-secret": "s3cret" })).toMatchObject({ status: 400 });
    expect(
      await call({ "x-n8n-secret": "s3cret" }, { userId: "me" }),
    ).toMatchObject({ status: 400 });
  });

  it("refuses a wrong secret, and any secret when none is configured", async () => {
    expect(await call({ "x-n8n-secret": "nope" }, { userId: USER })).toMatchObject({
      status: 401,
    });
    vi.stubEnv("N8N_WEBHOOK_SECRET", "");
    expect(await call({ "x-n8n-secret": "s3cret" }, { userId: USER })).toMatchObject({
      status: 401,
    });
  });

  it("defers to the session when no secret is sent", async () => {
    expect(await call({})).toEqual({ kind: "none" });
  });
});
