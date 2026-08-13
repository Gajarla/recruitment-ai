/**
 * Backfills data left behind by the previous deployment's AI-matching pipeline
 * (job_descriptions / candidates / matches — the old, pre-tracker schema) into the current
 * tracker tables (positions / submissions) that the rebuilt portal actually reads from.
 *
 * The two schemas were never disconnected: `positions.job_id`, `submissions.candidate_id`, and
 * `submissions.match_id` are still live foreign keys pointing at the legacy tables. What this
 * script does is walk those existing links and copy the legacy data into the current columns —
 * it does NOT invent new links, create new positions/submissions, or touch rows that have no
 * legacy link at all.
 *
 * Three independent steps, each additive-only (never overwrites a column that's already populated):
 *
 *   1. positions.jd_text / jd_file_name   <-  job_descriptions.content / file_name   (via job_id)
 *   2. submissions.email / phone /
 *      resume_text / resume_file_name     <-  candidates.email / phone / content / file_name
 *                                              (via candidate_id)
 *   3. submissions.ai_score / ai_reasoning /
 *      ai_above_threshold / ai_scored_at  <-  matches.score / reasoning / above_threshold / updated_at
 *                                              (via match_id)
 *
 * server/db.ts now encrypts candidate email/phone/content and JD text at the same boundary as
 * the tracker tables — but this script still reads those legacy columns with raw SQL (bypassing
 * that row-mapping layer, to keep this file self-contained), so a legacy row written before that
 * change is plaintext and one written after it is ciphertext. Every value read from a legacy
 * column is passed through `decryptField()` first — a no-op on plaintext, a real decrypt on
 * ciphertext — before being re-encrypted with `encryptField()` for the tracker column. This is
 * what keeps the script correct in both cases instead of silently double-encrypting.
 *
 * Usage (run from the repo root, same as `npm run dev` — picks up .env automatically):
 *
 *   npx tsx scripts/backfill-legacy-data.ts --dry-run     # preview only, no writes (do this first)
 *   npx tsx scripts/backfill-legacy-data.ts               # actually apply the backfill
 *   npx tsx scripts/backfill-legacy-data.ts --with-files  # also attempt to recover the original
 *                                                          # resume file (base64) from disk via
 *                                                          # candidates.file_path, best-effort —
 *                                                          # only meaningful if this machine can
 *                                                          # still see the old deployment's data/
 *                                                          # folder; silently skipped per-row if not.
 *
 * Safe to re-run: every step only fills columns that are currently NULL/empty, so running it
 * twice (or against a DB that's already partially backfilled) is a no-op the second time.
 */
import fs from "node:fs";
import path from "node:path";
import { db, sqlite } from "../server/db-client";
import { decryptField, encryptField } from "../server/crypto";

const DRY_RUN = process.argv.includes("--dry-run");
const WITH_FILES = process.argv.includes("--with-files");

const EXT_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".txt": "text/plain",
};

function log(...args: unknown[]) {
  console.log(...args);
}

function isEmpty(v: unknown): boolean {
  return v == null || v === "";
}

// ---------------------------------------------------------------------------------------------
// Step 1: positions.jd_text / jd_file_name  <-  job_descriptions.content / file_name (via job_id)
// ---------------------------------------------------------------------------------------------
async function backfillPositionsFromJobDescriptions() {
  log("\n=== Step 1: Positions <- legacy job_descriptions (via positions.job_id) ===");

  const rows = await db
    .prepare(
      `SELECT p.id, p.jd_file_name, jd.content, jd.file_name
       FROM positions p
       JOIN job_descriptions jd ON jd.id = p.job_id
       WHERE p.job_id IS NOT NULL AND (p.jd_text IS NULL OR p.jd_text = '')`
    )
    .all<{ id: number; jd_file_name: string | null; content: string; file_name: string }>();

  log(`Found ${rows.length} position(s) linked to a legacy JD with no jd_text yet.`);

  let updated = 0;
  for (const row of rows) {
    const jdFileName = isEmpty(row.jd_file_name) ? row.file_name : row.jd_file_name;
    const plainContent = decryptField(row.content)!;
    log(`  - position #${row.id}: filling jd_text (${plainContent.length} chars) + jd_file_name="${jdFileName}"`);
    if (!DRY_RUN) {
      await db
        .prepare(`UPDATE positions SET jd_text = ?, jd_file_name = ? WHERE id = ?`)
        .run(encryptField(plainContent), jdFileName, row.id);
      updated++;
    }
  }
  log(`Step 1 done: ${DRY_RUN ? `would update ${rows.length}` : `updated ${updated}`} position(s).`);
}

// ---------------------------------------------------------------------------------------------
// Step 2: submissions.email / phone / resume_text / resume_file_name  <-  candidates (via candidate_id)
// ---------------------------------------------------------------------------------------------
async function backfillSubmissionsFromCandidates() {
  log("\n=== Step 2: Submissions <- legacy candidates (via submissions.candidate_id) ===");

  const rows = await db
    .prepare(
      `SELECT s.id, s.email, s.phone, s.resume_text, s.resume_file_name, s.resume_file_base64, s.resume_file_mime,
              c.email AS c_email, c.phone AS c_phone, c.content AS c_content,
              c.file_name AS c_file_name, c.file_path AS c_file_path
       FROM submissions s
       JOIN candidates c ON c.id = s.candidate_id
       WHERE s.candidate_id IS NOT NULL
         AND (
           (s.email IS NULL OR s.email = '') OR
           (s.phone IS NULL OR s.phone = '') OR
           (s.resume_text IS NULL OR s.resume_text = '') OR
           (s.resume_file_name IS NULL OR s.resume_file_name = '')
         )`
    )
    .all<{
      id: number;
      email: string | null;
      phone: string | null;
      resume_text: string | null;
      resume_file_name: string | null;
      resume_file_base64: string | null;
      resume_file_mime: string | null;
      c_email: string | null;
      c_phone: string | null;
      c_content: string;
      c_file_name: string;
      c_file_path: string;
    }>();

  log(`Found ${rows.length} submission(s) linked to a legacy candidate with a gap to fill.`);

  let updated = 0;
  for (const row of rows) {
    const sets: string[] = [];
    const values: unknown[] = [];
    const fills: string[] = [];

    // Every c_* value may be plaintext (older legacy row) or ciphertext (written/touched after
    // server/db.ts started encrypting candidates) — decryptField() is a safe no-op either way.
    const cEmail = decryptField(row.c_email);
    const cPhone = decryptField(row.c_phone);
    const cContent = decryptField(row.c_content)!;

    if (isEmpty(row.email) && !isEmpty(cEmail)) {
      sets.push("email = ?");
      values.push(encryptField(cEmail));
      fills.push("email");
    }
    if (isEmpty(row.phone) && !isEmpty(cPhone)) {
      sets.push("phone = ?");
      values.push(encryptField(cPhone));
      fills.push("phone");
    }
    if (isEmpty(row.resume_text) && !isEmpty(cContent)) {
      sets.push("resume_text = ?");
      values.push(encryptField(cContent));
      fills.push(`resume_text (${cContent.length} chars)`);
    }
    if (isEmpty(row.resume_file_name) && !isEmpty(row.c_file_name)) {
      sets.push("resume_file_name = ?");
      values.push(row.c_file_name);
      fills.push(`resume_file_name="${row.c_file_name}"`);
    }

    // Optional, best-effort: recover the original file bytes from disk if this machine can
    // still see them. Only runs with --with-files, and only if the base64/mime are still empty.
    if (WITH_FILES && isEmpty(row.resume_file_base64) && row.c_file_path) {
      try {
        if (fs.existsSync(row.c_file_path)) {
          const buf = fs.readFileSync(row.c_file_path);
          const ext = path.extname(row.c_file_path).toLowerCase();
          const mime = EXT_MIME[ext] ?? "application/octet-stream";
          sets.push("resume_file_base64 = ?", "resume_file_mime = ?");
          values.push(encryptField(buf.toString("base64")), mime);
          fills.push(`resume_file_base64 (${buf.length} bytes, ${mime})`);
        } else {
          log(`  - submission #${row.id}: --with-files set but file not found on disk: ${row.c_file_path}`);
        }
      } catch (err) {
        log(`  - submission #${row.id}: --with-files read failed for ${row.c_file_path}: ${(err as Error).message}`);
      }
    }

    if (sets.length === 0) continue;

    log(`  - submission #${row.id}: filling ${fills.join(", ")}`);
    updated++;
    if (!DRY_RUN) {
      values.push(row.id);
      await db.prepare(`UPDATE submissions SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    }
  }
  log(`Step 2 done: ${DRY_RUN ? `would update ${updated}` : `updated ${updated}`} submission(s).`);
}

// ---------------------------------------------------------------------------------------------
// Step 3: submissions.ai_score / ai_reasoning / ai_above_threshold / ai_scored_at  <-  matches (via match_id)
// ---------------------------------------------------------------------------------------------
async function backfillSubmissionsFromMatches() {
  log("\n=== Step 3: Submissions <- legacy matches (via submissions.match_id) ===");

  const rows = await db
    .prepare(
      `SELECT s.id, m.score, m.reasoning, m.above_threshold, m.updated_at
       FROM submissions s
       JOIN matches m ON m.id = s.match_id
       WHERE s.match_id IS NOT NULL AND s.ai_score IS NULL`
    )
    .all<{ id: number; score: number; reasoning: string | null; above_threshold: number; updated_at: string }>();

  log(`Found ${rows.length} submission(s) linked to a legacy match with no ai_score yet.`);

  let updated = 0;
  for (const row of rows) {
    log(
      `  - submission #${row.id}: filling ai_score=${row.score}, ai_above_threshold=${row.above_threshold}` +
        (row.reasoning ? `, ai_reasoning (${row.reasoning.length} chars)` : "")
    );
    if (!DRY_RUN) {
      await db
        .prepare(
          `UPDATE submissions
           SET ai_score = ?, ai_reasoning = ?, ai_above_threshold = ?, ai_scored_at = ?
           WHERE id = ?`
        )
        .run(row.score, row.reasoning, row.above_threshold, row.updated_at, row.id);
      updated++;
    }
  }
  log(`Step 3 done: ${DRY_RUN ? `would update ${rows.length}` : `updated ${updated}`} submission(s).`);
}

async function main() {
  log(`Backfill starting — mode: ${DRY_RUN ? "DRY RUN (no writes)" : "LIVE (will write)"}${WITH_FILES ? ", --with-files enabled" : ""}`);
  log(`Target database: ${process.env.DATABASE_URL?.replace(/:[^:@]+@/, ":***@") ?? "(DATABASE_URL not set)"}`);

  await backfillPositionsFromJobDescriptions();
  await backfillSubmissionsFromCandidates();
  await backfillSubmissionsFromMatches();

  log("\nAll steps complete." + (DRY_RUN ? " Re-run without --dry-run to apply these changes." : ""));
  sqlite.close();
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exitCode = 1;
});
