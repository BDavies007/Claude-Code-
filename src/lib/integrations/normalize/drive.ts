/** The Drive file fields we request. */
export interface DriveFile {
  id: string;
  name?: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const PDF_MIME = "application/pdf";
export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** Larger files are listed by title only. */
export const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;

const EXPORTS: Record<string, string> = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.presentation": "text/plain",
  // Google exports CSV for the first sheet only.
  "application/vnd.google-apps.spreadsheet": "text/csv",
};

export type ReadPlan =
  | { kind: "export"; as: string }
  | { kind: "text" | "pdf" | "docx" }
  | { kind: "title-only"; note: string };

/** Decide how to get text out of a file. Pure, no network. */
export function planRead(file: DriveFile): ReadPlan {
  const exportAs = EXPORTS[file.mimeType];
  if (exportAs) return { kind: "export", as: exportAs };

  const kind =
    file.mimeType === PDF_MIME
      ? "pdf"
      : file.mimeType === DOCX_MIME
        ? "docx"
        : file.mimeType.startsWith("text/") ||
            file.mimeType === "application/json"
          ? "text"
          : null;
  if (!kind) {
    return { kind: "title-only", note: "This file type can't be read yet." };
  }
  if (Number(file.size ?? 0) > MAX_DOWNLOAD_BYTES) {
    return { kind: "title-only", note: "This file is over 20 MB." };
  }
  return { kind };
}

/** Accept a Drive folder link or a bare folder id; null if neither. */
export function parseFolderId(input: string): string | null {
  const value = input.trim();
  const fromUrl =
    /^https:\/\/drive\.google\.com\/(?:.*\/)?folders\/([\w-]+)/.exec(value) ??
    /^https:\/\/drive\.google\.com\/open\?(?:.*&)?id=([\w-]+)/.exec(value);
  if (fromUrl) return fromUrl[1];
  return /^[\w-]{10,}$/.test(value) ? value : null;
}
