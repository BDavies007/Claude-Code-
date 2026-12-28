import { describe, expect, it } from "vitest";
import { newOAuthState, verifyOAuthState } from "./oauth-state";

describe("Google OAuth state", () => {
  it("accepts only the state issued to this browser and user", () => {
    const { state, cookie } = newOAuthState("user-a");
    expect(verifyOAuthState(state, cookie, "user-a")).toBe(true);
    expect(verifyOAuthState(state, cookie, "user-b")).toBe(false);
    expect(verifyOAuthState(newOAuthState("user-a").state, cookie, "user-a")).toBe(false);
  });

  it("rejects a missing state or cookie", () => {
    const { state, cookie } = newOAuthState("user-a");
    expect(verifyOAuthState(null, cookie, "user-a")).toBe(false);
    expect(verifyOAuthState(state, undefined, "user-a")).toBe(false);
  });
});
