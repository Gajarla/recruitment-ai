import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { requireRole } from "./auth";
import { CONFIG } from "./config";
import {
  addNote,
  deleteNote,
  getCandidateById,
  getJobDescriptionById,
  getNoteById,
  getStats,
  getUnmatchedSummary,
  listAllMatches,
  listCandidates,
  listJobDescriptions,
  listMatchesForCandidate,
  listMatchesForJob,
  listNotesForCandidate,
  listUnmatchedSummaries,
  updateCandidateProfile,
  updateNote,
} from "./db";
import { deleteCandidateCompletely, deleteJobCompletely, refreshCandidateSummaryAndCsv } from "./pipeline";
import { listPairs, pendingCountForCandidate, pendingCountForJob, totalPendingCount } from "./progress";
import { listPositions, listSubmissions, STAFF_ROLES } from "./tracker-db";

export const router = Router();

// Every route in this file is part of the recruiting domain (AI matching, stats, notes) — off-limits
// to the admin role, same as the tracker's own Positions/Submissions routes.
router.use(requireRole(...STAFF_ROLES));

function makeUpload(destination: string) {
  const storage = multer.diskStorage({
    destination,
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[\\/:*?"<>|]+/g, "_");
      cb(null, safe);
    },
  });

  return multer({
    storage,
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!CONFIG.SUPPORTED_EXTENSIONS.includes(ext)) {
        cb(new Error(`Unsupported file type: ${ext}. Allowed: ${CONFIG.SUPPORTED_EXTENSIONS.join(", ")}`));
        return;
      }
      cb(null, true);
    },
    limits: { fileSize: 20 * 1024 * 1024 },
  });
}

const uploadCandidate = makeUpload(CONFIG.PATHS.candidateProfiles);
const uploadJob = makeUpload(CONFIG.PATHS.jds);

router.get("/stats", async (_req, res) => {
  const submissions = await listSubmissions();
  const [stats, positions] = await Promise.all([getStats(), listPositions()]);
  res.json({
    ...stats,
    pending: totalPendingCount(),
    totalPositions: positions.length,
    totalSubmissions: submissions.length,
    shortlistedSubmissions: submissions.filter((s) => s.ai_above_threshold).length,
    rejectedSubmissions: submissions.filter((s) => s.ai_scored_at && !s.ai_above_threshold).length,
  });
});

// ---- Live matching status ----

router.get("/pending", (_req, res) => {
  res.json(listPairs());
});

// ---- Job Descriptions ----

router.get("/jds", async (_req, res) => {
  const jobs = await Promise.all(
    (await listJobDescriptions()).map(async (job) => {
      const matches = await listMatchesForJob(job.id);
      return {
        ...job,
        matchCount: matches.length,
        shortlistedCount: matches.filter((m) => m.above_threshold).length,
        pendingCount: pendingCountForJob(job.id),
      };
    })
  );
  res.json(jobs);
});

router.get("/jds/:id", async (req, res) => {
  const job = await getJobDescriptionById(Number(req.params.id));
  if (!job) return res.status(404).json({ error: "Job not found" });

  const matches = await Promise.all(
    (await listMatchesForJob(job.id)).map(async (m) => ({
      ...m,
      candidate: await getCandidateById(m.candidate_id),
    }))
  );

  res.json({ job, matches, pendingCount: pendingCountForJob(job.id) });
});

router.post("/jds/upload", uploadJob.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  // The folder watcher picks this up automatically and runs the matching pipeline.
  res.status(202).json({ message: "Uploaded — matching will run shortly", fileName: req.file.filename });
});

router.delete("/jds/:id", requireRole("hr", "admin"), async (req, res) => {
  const deleted = await deleteJobCompletely(Number(req.params.id));
  if (!deleted) return res.status(404).json({ error: "Job not found" });
  res.status(204).end();
});

// ---- Candidates ----

router.get("/candidates", async (_req, res) => {
  const candidates = await Promise.all(
    (await listCandidates()).map(async (candidate) => {
      const matches = await listMatchesForCandidate(candidate.id);
      const shortlisted = matches.filter((m) => m.above_threshold);
      const unmatched = matches.length > 0 && shortlisted.length === 0 ? await getUnmatchedSummary(candidate.id) : undefined;
      return {
        ...candidate,
        bestScore: matches[0]?.score ?? null,
        matchCount: matches.length,
        fullyRejected: Boolean(unmatched),
        pendingCount: pendingCountForCandidate(candidate.id),
      };
    })
  );
  res.json(candidates);
});

router.get("/candidates/:id", async (req, res) => {
  const candidate = await getCandidateById(Number(req.params.id));
  if (!candidate) return res.status(404).json({ error: "Candidate not found" });

  const allMatches = await listMatchesForCandidate(candidate.id);
  const shortlisted = allMatches.filter((m) => m.above_threshold);
  const unmatched = allMatches.length > 0 && shortlisted.length === 0 ? await getUnmatchedSummary(candidate.id) : undefined;

  // Fully-rejected candidates get one consolidated reason instead of a
  // per-job list that's just the same "no" repeated for every role.
  const matches = unmatched
    ? []
    : await Promise.all(
        allMatches.map(async (m) => ({
          ...m,
          job: await getJobDescriptionById(m.job_id),
        }))
      );

  const notes = await listNotesForCandidate(candidate.id);

  res.json({
    candidate,
    matches,
    notes,
    unmatchedSummary: unmatched ?? null,
    pendingCount: pendingCountForCandidate(candidate.id),
  });
});

router.patch("/candidates/:id", async (req, res) => {
  const { name, email, phone } = req.body ?? {};
  const updated = await updateCandidateProfile(Number(req.params.id), { name, email, phone });
  if (!updated) return res.status(404).json({ error: "Candidate not found" });
  await refreshCandidateSummaryAndCsv(updated.id);
  res.json(updated);
});

router.post("/candidates/upload", uploadCandidate.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  res.status(202).json({ message: "Uploaded — matching will run shortly", fileName: req.file.filename });
});

router.delete("/candidates/:id", requireRole("hr", "admin"), async (req, res) => {
  const deleted = await deleteCandidateCompletely(Number(req.params.id));
  if (!deleted) return res.status(404).json({ error: "Candidate not found" });
  res.status(204).end();
});

// ---- Matches (Shortlisted / Rejected views) ----

router.get("/matches", async (req, res) => {
  const { status, jobId, candidateId } = req.query;
  const raw = await listAllMatches({
    aboveThreshold: status === "shortlisted" ? true : status === "rejected" ? false : undefined,
    jobId: jobId ? Number(jobId) : undefined,
    candidateId: candidateId ? Number(candidateId) : undefined,
  });
  const matches = await Promise.all(
    raw.map(async (m) => ({
      ...m,
      candidate: await getCandidateById(m.candidate_id),
      job: await getJobDescriptionById(m.job_id),
    }))
  );
  res.json(matches);
});

/**
 * Rejected view, split so a candidate who matched NOTHING shows up once with
 * one synthesized reason, instead of once per job they were compared to.
 * Candidates rejected for some roles but shortlisted for at least one other
 * still show per-role (that distinction is the point — reject-here,
 * shortlist-there is a real, simultaneous outcome).
 */
router.get("/rejected", async (_req, res) => {
  const unmatchedSummaries = await listUnmatchedSummaries();
  const unmatchedCandidateIds = new Set(unmatchedSummaries.map((u) => u.candidate_id));

  const rawPerJob = (await listAllMatches({ aboveThreshold: false })).filter((m) => !unmatchedCandidateIds.has(m.candidate_id));
  const perJob = await Promise.all(
    rawPerJob.map(async (m) => ({
      ...m,
      candidate: await getCandidateById(m.candidate_id),
      job: await getJobDescriptionById(m.job_id),
    }))
  );

  const unmatched = await Promise.all(
    unmatchedSummaries.map(async (u) => ({
      ...u,
      candidate: await getCandidateById(u.candidate_id),
    }))
  );

  res.json({ perJob, unmatched });
});

// ---- HR Notes ----

router.post("/notes", async (req, res) => {
  const { candidateId, jobId, author, note } = req.body ?? {};
  if (!candidateId || !note) return res.status(400).json({ error: "candidateId and note are required" });

  const saved = await addNote({
    candidateId: Number(candidateId),
    jobId: jobId ? Number(jobId) : null,
    author: author || "HR",
    note: String(note),
  });
  await refreshCandidateSummaryAndCsv(saved.candidate_id);
  res.status(201).json(saved);
});

router.get("/notes", async (req, res) => {
  const { candidateId } = req.query;
  if (!candidateId) return res.status(400).json({ error: "candidateId is required" });
  res.json(await listNotesForCandidate(Number(candidateId)));
});

router.patch("/notes/:id", async (req, res) => {
  const { note } = req.body ?? {};
  if (!note) return res.status(400).json({ error: "note is required" });
  const updated = await updateNote(Number(req.params.id), String(note));
  if (!updated) return res.status(404).json({ error: "Note not found" });
  await refreshCandidateSummaryAndCsv(updated.candidate_id);
  res.json(updated);
});

router.delete("/notes/:id", async (req, res) => {
  const existing = await getNoteById(Number(req.params.id));
  if (!existing) return res.status(404).json({ error: "Note not found" });
  await deleteNote(existing.id);
  await refreshCandidateSummaryAndCsv(existing.candidate_id);
  res.status(204).end();
});
