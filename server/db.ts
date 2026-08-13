import fs from "node:fs";
import { CONFIG } from "./config";
import { db } from "./db-client";
import { decryptField, encryptField } from "./crypto";

export { db };

fs.mkdirSync(CONFIG.PATHS.data, { recursive: true });

/** Creates the AI-matching pipeline's tables (job_descriptions/candidates/matches/notes/
 *  unmatched_summaries) if they don't exist yet. SQLite's own IF NOT EXISTS handles the
 *  idempotency; now_utc_text() is registered once as a real SQLite function in db-client.ts, so
 *  every DEFAULT/inline call to it below just works without a schema-side definition here. */
export async function initSchema(): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS job_descriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      email TEXT,
      phone TEXT,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES job_descriptions(id) ON DELETE CASCADE,
      score REAL NOT NULL,
      reasoning TEXT,
      above_threshold INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text()),
      UNIQUE(candidate_id, job_id)
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      job_id INTEGER REFERENCES job_descriptions(id) ON DELETE SET NULL,
      author TEXT,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    -- One row per candidate who does not clear the threshold for ANY job on
    -- file. Holds a single synthesized reason instead of repeating one
    -- rejection reasoning per job. Row is deleted the moment the candidate
    -- picks up a shortlist anywhere.
    CREATE TABLE IF NOT EXISTS unmatched_summaries (
      candidate_id INTEGER PRIMARY KEY REFERENCES candidates(id) ON DELETE CASCADE,
      reasoning TEXT NOT NULL,
      job_count INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    CREATE INDEX IF NOT EXISTS idx_matches_candidate ON matches(candidate_id);
    CREATE INDEX IF NOT EXISTS idx_matches_job ON matches(job_id);
    CREATE INDEX IF NOT EXISTS idx_notes_candidate ON notes(candidate_id);
  `);
}

export type JobDescriptionRow = {
  id: number;
  title: string;
  file_name: string;
  file_path: string;
  file_hash: string;
  content: string;
  created_at: string;
  updated_at: string;
};

export type CandidateRow = {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  file_name: string;
  file_path: string;
  file_hash: string;
  content: string;
  created_at: string;
  updated_at: string;
};

export type MatchRow = {
  id: number;
  candidate_id: number;
  job_id: number;
  score: number;
  reasoning: string | null;
  above_threshold: number;
  created_at: string;
  updated_at: string;
};

export type NoteRow = {
  id: number;
  candidate_id: number;
  job_id: number | null;
  author: string | null;
  note: string;
  created_at: string;
};

export type UnmatchedSummaryRow = {
  candidate_id: number;
  reasoning: string;
  job_count: number;
  fingerprint: string;
  created_at: string;
  updated_at: string;
};

/** Insert a new JD row, or update it in place if the file_name already exists but content changed. */
// The legacy AI-matching pipeline's own tables (candidates/job_descriptions) predate the
// tracker's field-level encryption — this brings candidate email/phone/resume content and JD
// text up to the same standard as positions/submissions/jd_library, at the same boundary
// (encrypt on write, decrypt on read, right here in the row-mapping functions) so every existing
// caller (pipeline.ts, routes.ts, the matcher) keeps working with plaintext transparently.
function decryptJobDescriptionRow(row: JobDescriptionRow): JobDescriptionRow {
  return { ...row, content: decryptField(row.content)! };
}
function decryptCandidateRow(row: CandidateRow): CandidateRow {
  return { ...row, email: decryptField(row.email), phone: decryptField(row.phone), content: decryptField(row.content)! };
}

export async function upsertJobDescription(data: {
  title: string;
  fileName: string;
  filePath: string;
  fileHash: string;
  content: string;
}): Promise<{ row: JobDescriptionRow; isNew: boolean; changed: boolean }> {
  const existing = await db.prepare("SELECT * FROM job_descriptions WHERE file_name = ?").get<JobDescriptionRow>(data.fileName);

  if (!existing) {
    const info = await db
      .prepare("INSERT INTO job_descriptions (title, file_name, file_path, file_hash, content) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .run(data.title, data.fileName, data.filePath, data.fileHash, encryptField(data.content));
    const row = (await getJobDescriptionById(info.lastInsertRowid))!;
    return { row, isNew: true, changed: true };
  }

  // file_hash is never encrypted, so this comparison against the raw row is unaffected.
  if (existing.file_hash === data.fileHash) {
    return { row: decryptJobDescriptionRow(existing), isNew: false, changed: false };
  }

  await db
    .prepare("UPDATE job_descriptions SET title = ?, file_path = ?, file_hash = ?, content = ?, updated_at = now_utc_text() WHERE id = ?")
    .run(data.title, data.filePath, data.fileHash, encryptField(data.content), existing.id);

  return { row: (await getJobDescriptionById(existing.id))!, isNew: false, changed: true };
}

export async function upsertCandidate(data: {
  name: string | null;
  email: string | null;
  phone: string | null;
  fileName: string;
  filePath: string;
  fileHash: string;
  content: string;
}): Promise<{ row: CandidateRow; isNew: boolean; changed: boolean }> {
  const existing = await db.prepare("SELECT * FROM candidates WHERE file_name = ?").get<CandidateRow>(data.fileName);

  if (!existing) {
    const info = await db
      .prepare("INSERT INTO candidates (name, email, phone, file_name, file_path, file_hash, content) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .run(data.name, encryptField(data.email), encryptField(data.phone), data.fileName, data.filePath, data.fileHash, encryptField(data.content));
    const row = (await getCandidateById(info.lastInsertRowid))!;
    return { row, isNew: true, changed: true };
  }

  if (existing.file_hash === data.fileHash) {
    return { row: decryptCandidateRow(existing), isNew: false, changed: false };
  }

  await db
    .prepare(
      `UPDATE candidates SET name = COALESCE(?, name), email = COALESCE(?, email), phone = COALESCE(?, phone),
       file_path = ?, file_hash = ?, content = ?, updated_at = now_utc_text() WHERE id = ?`
    )
    .run(data.name, encryptField(data.email), encryptField(data.phone), data.filePath, data.fileHash, encryptField(data.content), existing.id);

  return { row: (await getCandidateById(existing.id))!, isNew: false, changed: true };
}

export async function updateCandidateProfile(
  id: number,
  data: { name?: string; email?: string; phone?: string }
): Promise<CandidateRow | undefined> {
  const current = await getCandidateById(id);
  if (!current) return undefined;
  await db
    .prepare("UPDATE candidates SET name = ?, email = ?, phone = ?, updated_at = now_utc_text() WHERE id = ?")
    .run(
      data.name ?? current.name,
      encryptField(data.email ?? current.email),
      encryptField(data.phone ?? current.phone),
      id
    );
  return getCandidateById(id);
}

export async function getJobDescriptionById(id: number): Promise<JobDescriptionRow | undefined> {
  const row = await db.prepare("SELECT * FROM job_descriptions WHERE id = ?").get<JobDescriptionRow>(id);
  return row ? decryptJobDescriptionRow(row) : undefined;
}

/** Deletes the JD row. Matches referencing it cascade via the FK. Caller handles files/reconciliation. */
export async function deleteJobDescription(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM job_descriptions WHERE id = ?").run(id);
  return info.changes > 0;
}

/** Deletes the candidate row. Matches/notes/unmatched-summary referencing it cascade via FK. Caller handles files. */
export async function deleteCandidate(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM candidates WHERE id = ?").run(id);
  return info.changes > 0;
}

export async function getCandidateById(id: number): Promise<CandidateRow | undefined> {
  const row = await db.prepare("SELECT * FROM candidates WHERE id = ?").get<CandidateRow>(id);
  return row ? decryptCandidateRow(row) : undefined;
}

export async function listJobDescriptions(): Promise<JobDescriptionRow[]> {
  const rows = await db.prepare("SELECT * FROM job_descriptions ORDER BY created_at DESC").all<JobDescriptionRow>();
  return rows.map(decryptJobDescriptionRow);
}

export async function listCandidates(): Promise<CandidateRow[]> {
  const rows = await db.prepare("SELECT * FROM candidates ORDER BY created_at DESC").all<CandidateRow>();
  return rows.map(decryptCandidateRow);
}

export async function upsertMatch(data: {
  candidateId: number;
  jobId: number;
  score: number;
  reasoning: string;
  aboveThreshold: boolean;
}): Promise<MatchRow> {
  await db
    .prepare(
      `INSERT INTO matches (candidate_id, job_id, score, reasoning, above_threshold)
       VALUES (@candidateId, @jobId, @score, @reasoning, @aboveThreshold)
       ON CONFLICT(candidate_id, job_id) DO UPDATE SET
         score = excluded.score,
         reasoning = excluded.reasoning,
         above_threshold = excluded.above_threshold,
         updated_at = now_utc_text()`
    )
    .run({ ...data, aboveThreshold: data.aboveThreshold ? 1 : 0 });

  return (await db
    .prepare("SELECT * FROM matches WHERE candidate_id = ? AND job_id = ?")
    .get<MatchRow>(data.candidateId, data.jobId))!;
}

export async function listMatchesForCandidate(candidateId: number): Promise<MatchRow[]> {
  return db.prepare("SELECT * FROM matches WHERE candidate_id = ? ORDER BY score DESC").all<MatchRow>(candidateId);
}

export async function listMatchesForJob(jobId: number): Promise<MatchRow[]> {
  return db.prepare("SELECT * FROM matches WHERE job_id = ? ORDER BY score DESC").all<MatchRow>(jobId);
}

export async function getMatchById(id: number): Promise<MatchRow | undefined> {
  return db.prepare("SELECT * FROM matches WHERE id = ?").get<MatchRow>(id);
}

export async function listAllMatches(filter?: {
  aboveThreshold?: boolean;
  jobId?: number;
  candidateId?: number;
}): Promise<MatchRow[]> {
  const clauses: string[] = [];
  const params: Record<string, string | number | null> = {};

  if (filter?.aboveThreshold !== undefined) {
    clauses.push("above_threshold = @aboveThreshold");
    params.aboveThreshold = filter.aboveThreshold ? 1 : 0;
  }
  if (filter?.jobId !== undefined) {
    clauses.push("job_id = @jobId");
    params.jobId = filter.jobId;
  }
  if (filter?.candidateId !== undefined) {
    clauses.push("candidate_id = @candidateId");
    params.candidateId = filter.candidateId;
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return db.prepare(`SELECT * FROM matches ${where} ORDER BY score DESC`).all<MatchRow>(params);
}

export async function addNote(data: {
  candidateId: number;
  jobId: number | null;
  author: string | null;
  note: string;
}): Promise<NoteRow> {
  const info = await db
    .prepare("INSERT INTO notes (candidate_id, job_id, author, note) VALUES (?, ?, ?, ?) RETURNING id")
    .run(data.candidateId, data.jobId, data.author, data.note);
  return (await db.prepare("SELECT * FROM notes WHERE id = ?").get<NoteRow>(info.lastInsertRowid))!;
}

export async function listNotesForCandidate(candidateId: number): Promise<NoteRow[]> {
  return db.prepare("SELECT * FROM notes WHERE candidate_id = ? ORDER BY created_at DESC").all<NoteRow>(candidateId);
}

export async function getNoteById(id: number): Promise<NoteRow | undefined> {
  return db.prepare("SELECT * FROM notes WHERE id = ?").get<NoteRow>(id);
}

export async function updateNote(id: number, note: string): Promise<NoteRow | undefined> {
  await db.prepare("UPDATE notes SET note = ? WHERE id = ?").run(note, id);
  return getNoteById(id);
}

export async function deleteNote(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM notes WHERE id = ?").run(id);
  return info.changes > 0;
}

export async function upsertUnmatchedSummary(data: {
  candidateId: number;
  reasoning: string;
  jobCount: number;
  fingerprint: string;
}): Promise<UnmatchedSummaryRow> {
  await db
    .prepare(
      `INSERT INTO unmatched_summaries (candidate_id, reasoning, job_count, fingerprint)
       VALUES (@candidateId, @reasoning, @jobCount, @fingerprint)
       ON CONFLICT(candidate_id) DO UPDATE SET
         reasoning = excluded.reasoning,
         job_count = excluded.job_count,
         fingerprint = excluded.fingerprint,
         updated_at = now_utc_text()`
    )
    .run(data);
  return (await getUnmatchedSummary(data.candidateId))!;
}

export async function getUnmatchedSummary(candidateId: number): Promise<UnmatchedSummaryRow | undefined> {
  return db.prepare("SELECT * FROM unmatched_summaries WHERE candidate_id = ?").get<UnmatchedSummaryRow>(candidateId);
}

export async function deleteUnmatchedSummary(candidateId: number): Promise<void> {
  await db.prepare("DELETE FROM unmatched_summaries WHERE candidate_id = ?").run(candidateId);
}

export async function listUnmatchedSummaries(): Promise<UnmatchedSummaryRow[]> {
  return db.prepare("SELECT * FROM unmatched_summaries ORDER BY updated_at DESC").all<UnmatchedSummaryRow>();
}

export async function getStats() {
  const totalCandidates = (await db.prepare("SELECT COUNT(*) AS c FROM candidates").get<{ c: number }>())!.c;
  const totalJobs = (await db.prepare("SELECT COUNT(*) AS c FROM job_descriptions").get<{ c: number }>())!.c;
  const shortlisted = (
    await db.prepare("SELECT COUNT(*) AS c FROM matches WHERE above_threshold = 1").get<{ c: number }>()
  )!.c;
  const rejected = (
    await db.prepare("SELECT COUNT(*) AS c FROM matches WHERE above_threshold = 0").get<{ c: number }>()
  )!.c;
  const noMatchFound = (await db.prepare("SELECT COUNT(*) AS c FROM unmatched_summaries").get<{ c: number }>())!.c;
  return { totalCandidates, totalJobs, shortlisted, rejected, noMatchFound };
}
