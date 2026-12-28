import { describe, expect, it } from "vitest";
import { chunkText, cleanText } from "./chunk";

describe("chunkText", () => {
  it("returns nothing for empty text and one chunk for short text", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("short")).toEqual(["short"]);
  });

  it("covers every word, within the size limit, even without spaces", () => {
    const words = Array.from({ length: 2000 }, (_, i) => `word${i}`);
    const chunks = chunkText(words.join(" "));
    expect(chunks.every((c) => c.length <= 1500)).toBe(true);
    const found = new Set(chunks.flatMap((c) => c.split(" ")));
    expect(words.every((w) => found.has(w))).toBe(true);
    expect(chunkText("x".repeat(5000)).length).toBe(4);
  });

  it("prefers paragraph breaks", () => {
    const a = "a".repeat(1000);
    expect(chunkText(`${a}\n\n${"b".repeat(1000)}`)[0]).toBe(a);
  });
});

it("cleanText removes characters Postgres rejects", () => {
  expect(cleanText("\uFEFFa\u0000b \r\n\r\n\r\n\r\nc")).toBe("ab\n\nc");
});
