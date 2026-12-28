import { expect, it } from "vitest";
import { DOCX_MIME, parseFolderId, planRead } from "./drive";

it("picks how to read each file type", () => {
  const plan = (mimeType: string, size?: string) =>
    planRead({ id: "1", mimeType, size });
  expect(plan("application/vnd.google-apps.document")).toEqual({
    kind: "export",
    as: "text/plain",
  });
  expect(plan("application/vnd.google-apps.spreadsheet")).toMatchObject({
    as: "text/csv",
  });
  expect(plan("application/pdf").kind).toBe("pdf");
  expect(plan(DOCX_MIME).kind).toBe("docx");
  expect(plan("text/markdown").kind).toBe("text");
  expect(plan("image/png").kind).toBe("title-only");
  expect(plan("application/pdf", "99999999").kind).toBe("title-only");
});

it("accepts folder links and ids, and rejects anything else", () => {
  const id = "1AbC_def-GHIjk";
  expect(parseFolderId(`https://drive.google.com/drive/folders/${id}?usp=x`)).toBe(id);
  expect(parseFolderId(`https://drive.google.com/drive/u/0/folders/${id}`)).toBe(id);
  expect(parseFolderId(` ${id} `)).toBe(id);
  expect(parseFolderId("https://docs.google.com/document/d/abc/edit")).toBeNull();
  expect(parseFolderId("x' or name contains 'y")).toBeNull();
  expect(parseFolderId("")).toBeNull();
});
