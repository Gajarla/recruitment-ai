import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");

export const CONFIG = {
  PORT: Number(process.env.PORT || 4000),

  // Local SQLite file path — everything (Positions, Submissions, Users, audit log, the
  // AI-matching candidates/JDs/matches tables) lives in this one file. No database server to
  // install or point at; leave unset and it defaults to data/app.db next to this project.
  DATABASE_URL: process.env.DATABASE_URL || "",

  OPENAI_API_KEY: process.env.OPENAI_API_KEY || "",
  // gpt-4o-mini was fine for simple extraction, but the content-relevance check (is this
  // actually a JD/resume?) and the multi-factor fit scoring benefit from a stronger model's
  // judgment — worth the cost difference for a low-volume internal tool. gpt-5 is OpenAI's
  // current flagship (successor to gpt-4o); override via .env if a different model is preferred.
  OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-5",

  // Match threshold as a 0-100 percentage. A JD<->candidate pair scoring at or
  // above this goes to "shortlisted", otherwise "rejected".
  MATCH_THRESHOLD: Number(process.env.MATCH_THRESHOLD || 75),

  // gpt-5 can take a little longer per call than gpt-4o did — 30s was cutting it close and
  // risked a real, still-in-progress call being aborted and retried needlessly.
  AI_TIMEOUT_MS: Number(process.env.AI_TIMEOUT_MS || 45000),
  AI_MAX_RETRIES: Number(process.env.AI_MAX_RETRIES || 3),
  // How many JD<->candidate scoring calls run at once (keeps us under OpenAI rate limits).
  MATCH_CONCURRENCY: Number(process.env.MATCH_CONCURRENCY || 3),

  // ClamAV daemon (clamd) for scanning Position/Submission document uploads — required. Every
  // upload is blocked while these are unset; set both once ClamAV is installed on the server.
  CLAMD_HOST: process.env.CLAMD_HOST || "",
  CLAMD_PORT: Number(process.env.CLAMD_PORT || 3310),

  // HTTPS — set both to serve the app directly over TLS (no separate reverse proxy needed). Leave
  // unset to keep serving plain HTTP on PORT. HTTPS_PORT defaults to 443.
  SSL_CERT_PATH: process.env.SSL_CERT_PATH || "",
  SSL_KEY_PATH: process.env.SSL_KEY_PATH || "",
  HTTPS_PORT: Number(process.env.HTTPS_PORT || 443),

  // Everything under data/ here is still plain files on disk — only the database moved to
  // Postgres. These folders back the file-watched AI-matching pipeline (candidate resumes and
  // JDs dropped in, sorted into shortlisted/rejected/summary), which is unrelated to the
  // Positions/Submissions tracker's storage.
  PATHS: {
    root: ROOT,
    data: DATA_DIR,
    candidateProfiles: path.join(DATA_DIR, "candidate-profiles"),
    jds: path.join(DATA_DIR, "jds"),
    shortlisted: path.join(DATA_DIR, "shortlisted"),
    rejected: path.join(DATA_DIR, "rejected"),
    summary: path.join(DATA_DIR, "summary"),
  },

  SUPPORTED_EXTENSIONS: [".pdf", ".docx", ".txt"],

  // Auth — local/internal tool, so a single signing secret + long-lived cookie
  // is enough; no refresh-token rotation or external identity provider.
  JWT_SECRET: process.env.JWT_SECRET || "dev-only-insecure-secret-change-me",
  SESSION_DAYS: 7,

  // AES-256-GCM key (64 hex chars / 32 bytes) for encrypting resume text, JD text, email, and
  // phone at rest. Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || "",
};
