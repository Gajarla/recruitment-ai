import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/** Extracts plain text from a PDF, DOCX, or TXT buffer — shared by both file-path and in-memory (upload) callers. */
export async function extractTextFromBuffer(buffer: Buffer, ext: string): Promise<string> {
  const normalizedExt = ext.toLowerCase();

  if (normalizedExt === ".pdf") {
    // pdf-parse's default export runs a debug code path when required directly
    // in some bundlers; the dynamic import + .default dance sidesteps that.
    const pdfParse = (await import("pdf-parse")).default;
    const result = await pdfParse(buffer);
    return result.text.trim();
  }

  if (normalizedExt === ".docx") {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer });
    return result.value.trim();
  }

  if (normalizedExt === ".txt") {
    return buffer.toString("utf-8").trim();
  }

  throw new Error(`Unsupported file type: ${normalizedExt}`);
}

/** Extracts plain text from a PDF, DOCX, or TXT file on disk. */
export async function extractText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  const buffer = await fs.readFile(filePath);
  return extractTextFromBuffer(buffer, ext);
}

export function hashFile(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export async function hashFileAtPath(filePath: string): Promise<string> {
  const buffer = await fs.readFile(filePath);
  return hashFile(buffer);
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_RE = /(\+?\d[\d\s().-]{8,}\d)/;

export function guessEmail(text: string): string | null {
  return text.match(EMAIL_RE)?.[0] ?? null;
}

export function guessPhone(text: string): string | null {
  return text.match(PHONE_RE)?.[0]?.trim() ?? null;
}

/** Best-effort guess at a person's name: the first short, letters-only non-empty line. */
export function guessName(text: string, fallbackFileName: string): string {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines.slice(0, 5)) {
    const words = line.split(/\s+/);
    if (
      words.length >= 2 &&
      words.length <= 4 &&
      line.length <= 60 &&
      /^[A-Za-z.'-]+(\s+[A-Za-z.'-]+){1,3}$/.test(line)
    ) {
      return line;
    }
  }

  return path.basename(fallbackFileName, path.extname(fallbackFileName)).replace(/[_-]+/g, " ").trim();
}

/** Best-effort guess at a JD's title: the first non-empty line, capped in length. */
export function guessTitle(text: string, fallbackFileName: string): string {
  const firstLine = text.split("\n").map((l) => l.trim()).find(Boolean);
  if (firstLine && firstLine.length <= 100) return firstLine;
  return path.basename(fallbackFileName, path.extname(fallbackFileName)).replace(/[_-]+/g, " ").trim();
}
