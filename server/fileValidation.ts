import path from "node:path";
import { extractTextFromBuffer } from "./parser";
import { scanBuffer } from "./antivirus";

/** Positions (JDs) and Submissions (resumes) accept only these — deliberately tighter than the
 * legacy watched-folder pipeline's CONFIG.SUPPORTED_EXTENSIONS, which still allows .txt. */
export const ALLOWED_UPLOAD_EXTENSIONS = [".pdf", ".docx"];

// A static hard ceiling for multer's own limit (set once, at router setup, so it can't be a
// per-request DB lookup) — generous on purpose. The REAL, admin-configurable limit (Admin ->
// Settings -> Max Upload Size, default 1 MB) is enforced dynamically below in
// validateAndExtractUpload, which is the check that actually runs on every upload.
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB hard ceiling

/** The current admin-configured upload size limit, in bytes — read fresh so a Settings change
 *  takes effect on the next upload with no restart. Falls back to 1 MB if settings can't be read. */
async function getEffectiveMaxUploadBytes(): Promise<number> {
  try {
    const { getAppSettings } = await import("./tracker-db");
    const settings = await getAppSettings();
    return settings.max_upload_mb * 1024 * 1024;
  } catch {
    return 1 * 1024 * 1024;
  }
}

// The actual first bytes of a well-formed file of each type — independent of what the filename
// claims. Catches a renamed file (e.g. a script saved as "resume.pdf") or one that's simply
// corrupted, before it ever reaches a parser or the LLM.
const MAGIC_BYTES: Record<string, Buffer[]> = {
  ".pdf": [Buffer.from([0x25, 0x50, 0x44, 0x46])], // %PDF
  ".docx": [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]), // PK\x03\x04 — a .docx is a zip archive
    Buffer.from([0x50, 0x4b, 0x05, 0x06]), // PK\x05\x06 — empty zip archive
    Buffer.from([0x50, 0x4b, 0x07, 0x08]), // PK\x07\x08 — spanned zip archive
  ],
};

export class UploadValidationError extends Error {}

/** Strips control characters and path-like segments from a filename before it's stored — it's
 * only ever displayed as text (never used to build a filesystem path), but a filename is still
 * user-controlled input and shouldn't be trusted verbatim into the database or logs. */
export function sanitizeFileName(name: string): string {
  const base = path.basename(name); // drops any directory traversal (../, C:\, etc.)
  // eslint-disable-next-line no-control-regex
  const stripped = base.replace(/[\x00-\x1f\x7f]/g, "").trim();
  return stripped.slice(0, 255) || "document";
}

function hasValidMagicBytes(buffer: Buffer, ext: string): boolean {
  const signatures = MAGIC_BYTES[ext.toLowerCase()];
  if (!signatures) return false;
  return signatures.some((sig) => buffer.length >= sig.length && buffer.subarray(0, sig.length).equals(sig));
}

/**
 * Runs every non-AI check an uploaded Position/Submission document must pass, in order from
 * cheapest to most expensive: extension, size, magic bytes, antivirus, then actual text
 * extraction (a file can have a valid signature and still be unreadable/corrupted inside).
 * Throws UploadValidationError with a message safe to show the user; returns the extracted text
 * on success so callers don't have to parse the buffer twice.
 */
export async function validateAndExtractUpload(buffer: Buffer, originalName: string): Promise<string> {
  const ext = path.extname(originalName).toLowerCase();

  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
    throw new UploadValidationError(
      `Unsupported file type "${ext || "unknown"}". Only PDF and DOCX files are accepted.`
    );
  }

  if (buffer.length === 0) {
    throw new UploadValidationError("The uploaded file is empty.");
  }
  const effectiveMaxBytes = await getEffectiveMaxUploadBytes();
  if (buffer.length > effectiveMaxBytes) {
    throw new UploadValidationError(
      `File is too large (${(buffer.length / (1024 * 1024)).toFixed(2)} MB). Maximum allowed is ${(effectiveMaxBytes / (1024 * 1024)).toFixed(0)} MB.`
    );
  }

  if (!hasValidMagicBytes(buffer, ext)) {
    throw new UploadValidationError(
      `This file doesn't look like a valid ${ext.slice(1).toUpperCase()} — it may be corrupted or renamed from a different file type.`
    );
  }

  const scanResult = await scanBuffer(buffer, originalName);
  if (!scanResult.clean) {
    // scanResult.reason already names ClamAV explicitly (see antivirus.ts) so this reads as one
    // clear sentence instead of a generic "blocked by the antivirus scan" wrapper around it.
    throw new UploadValidationError(scanResult.reason ?? "This file was blocked by antivirus scanning.");
  }

  let text: string;
  try {
    text = await extractTextFromBuffer(buffer, ext);
  } catch {
    throw new UploadValidationError(
      "This file's contents couldn't be read — it may be corrupted, password-protected, or scanned images without selectable text."
    );
  }

  if (!text || text.trim().length < 30) {
    throw new UploadValidationError(
      "This file didn't contain enough readable text — it may be corrupted, blank, or a scanned image without selectable text."
    );
  }

  return text;
}
