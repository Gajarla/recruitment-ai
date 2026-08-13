import path from "node:path";
import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { requireAuth, requireRole } from "./auth";
import { getCandidateById, getJobDescriptionById, getMatchById } from "./db";
import {
  attachResumeFile,
  CLOSED_STATUSES,
  computeFollowUpHealth,
  computeMargin,
  countPurgeCandidates,
  createCurrency,
  createInterview,
  createJdLibraryEntry,
  createListItem,
  createPosition,
  createSubmission,
  createUser,
  deleteCurrency,
  deleteInterview,
  deleteJdLibraryEntry,
  deleteListItem,
  deletePosition,
  deleteSubmission,
  deleteUser,
  getAppSettings,
  getHrPermissions,
  getInterviewById,
  getJdLibraryById,
  getPositionById,
  getScoringConfig,
  getSubmissionById,
  getSubmissionResumeFile,
  getUserByEmail,
  getUserById,
  listAllListItems,
  listAuditLog,
  listAuditLogForEntity,
  listCurrencies,
  listInterviews,
  listInterviewsForSubmission,
  listItemsByCategory,
  listJdLibrary,
  listPositions,
  listSubmissions,
  listUsers,
  purgeOldRecords,
  recordAudit,
  resolveLinkedJdForPosition,
  ROLE_REGION,
  STAFF_ROLES,
  updateAppSettings,
  updateCurrency,
  updateHrPermissions,
  updateInterview,
  cacheSailotechResumeFormat,
  updateInterviewQuestions,
  updateJdInterviewQuestions,
  updateJdLibraryEntry,
  updateListItem,
  updatePosition,
  updateScoringConfig,
  updateSubmissionScore,
  updateSubmission,
  updateUser,
  type SubmissionRow,
} from "./tracker-db";
import { rescoreSubmissionsForPosition, scoreSubmissionAgainstPosition } from "./tracker-matching";
import {
  ContentMismatchError,
  createLimiter,
  DEFAULT_POSITION_INTERVIEW_PROMPT,
  extractJdCriteria,
  extractPositionFields,
  extractSubmissionFields,
  formatSailotechResume,
  generateInterviewQuestions,
  generateJdInterviewQuestions,
  refineInterviewQuestions,
  type InterviewQuestions as InterviewQuestionsShape,
} from "./matcher";
import { ALLOWED_UPLOAD_EXTENSIONS, MAX_UPLOAD_BYTES, sanitizeFileName, UploadValidationError, validateAndExtractUpload } from "./fileValidation";
import { buildSailotechResumePdf, fallbackSailotechResumeFormat } from "./resumeDoc";
import { buildAiScoreReportPdf, buildReportPdf, type AiScoreReportData, type ReportColumn } from "./reportBuilder";
import { CONFIG } from "./config";

const bulkScoreLimit = createLimiter(CONFIG.MATCH_CONCURRENCY);

// Documents uploaded for AI extraction never need to land on disk or in a watched folder —
// parse the buffer in memory and discard it. Extension/size are checked again inside
// validateAndExtractUpload (which also does the magic-byte, antivirus, and corrupted-file
// checks) — multer's fileFilter runs first purely so an obviously-wrong file is rejected before
// its bytes are even fully received.
const uploadForExtraction = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
      cb(new Error(`Unsupported file type: ${ext}. Only PDF and DOCX files are accepted.`));
      return;
    }
    cb(null, true);
  },
});

/** UploadValidationError/ContentMismatchError carry a message that's already safe and clear to
 * show the user; anything else gets a generic wrapper so raw internals never leak into the UI. */
function extractionErrorMessage(error: unknown): string {
  if (error instanceof UploadValidationError || error instanceof ContentMismatchError) return error.message;
  console.error("[extraction] Unexpected error:", error);
  return "Something went wrong reading that document. Please try again.";
}

export const trackerRouter = Router();

trackerRouter.use(requireAuth);

/** Every recruiting screen (Positions, Submissions, Dashboard, Shortlisted/Rejected/Summary) — admin
 * included, same as HR. */
const requireStaff = requireRole(...STAFF_ROLES);

/** Write access to Positions and JD Library, plus Data Retention — admin has the same write access
 * as HR here (STAFF_ROLES already covers read access; this is specifically the create/edit/delete
 * routes that used to be HR-only). */
const requireHr = requireRole("hr", "admin");

async function enrichSubmission(s: SubmissionRow) {
  const { marginHr, marginPct } = computeMargin(s.resource_rate_hr, s.customer_rate_hr);
  return {
    ...s,
    margin_hr: marginHr,
    margin_pct: marginPct,
    follow_up_health: computeFollowUpHealth(s.status, s.follow_up_date),
    position: s.position_id ? await getPositionById(s.position_id) : null,
  };
}

/** enrichSubmission() plus the HR "view rates & margins" permission check (Admin -> Settings) —
 * a separate wrapper rather than baking this into enrichSubmission itself, since it needs req.user
 * and enrichSubmission is also used from contexts that don't have a request (none currently, but
 * keeping the concerns separate avoids that becoming a trap later). Recruiters are unaffected —
 * this toggle restricts HR and Admin alike, since Admin now has the same access as HR. */
async function enrichSubmissionForRequest(req: import("express").Request, s: SubmissionRow) {
  const enriched = await enrichSubmission(s);
  if (req.user!.role !== "hr" && req.user!.role !== "admin") return enriched;
  const perms = await getHrPermissions();
  if (perms.view_rates_margins) return enriched;
  return { ...enriched, resource_rate_hr: null, customer_rate_hr: null, margin_hr: null, margin_pct: null };
}

/** HR sees every region; a recruiter role is pinned to exactly one region. */
function regionFor(req: import("express").Request): string | null {
  return ROLE_REGION[req.user!.role];
}

function actorFor(req: import("express").Request) {
  return { id: req.user!.id, email: req.user!.email, role: req.user!.role };
}

// ---- Positions ----

trackerRouter.get("/positions", requireStaff, async (_req, res) => {
  res.json(await listPositions());
});

/** The generalized starting text for a new Position's "Interview Instructions" box — the client
 * pre-fills the field with this on the New Position form; whatever the recruiter saves (edited or
 * as-is) becomes that position's own stored prompt from then on. Admin-editable (Settings) and
 * stored in the DB; DEFAULT_POSITION_INTERVIEW_PROMPT is only a code-level fallback for the
 * near-impossible case the DB value is somehow empty. Registered before "/positions/:id" so its
 * literal path always wins over the param route. */
trackerRouter.get("/positions/interview-prompt-default", requireStaff, async (_req, res) => {
  const settings = await getAppSettings();
  res.json({ prompt: settings.default_interview_prompt || DEFAULT_POSITION_INTERVIEW_PROMPT });
});

/** Single-position detail — feeds the dedicated Position detail page (not just the list/dialog). */
trackerRouter.get("/positions/:id", requireStaff, async (req, res) => {
  const position = await getPositionById(Number(req.params.id));
  if (!position) return res.status(404).json({ error: "Position not found" });
  res.json(position);
});

trackerRouter.post("/positions", requireHr, async (req, res) => {
  const b = req.body ?? {};
  if (!b.positionCode || !b.position) return res.status(400).json({ error: "positionCode and position are required" });
  const created = await createPosition(b);
  await recordAudit({ actor: actorFor(req), action: "position_created", entityType: "position", entityId: created.id, details: created.position, ipAddress: req.ip });
  res.status(201).json(created);
});

/** Parses an uploaded JD and proposes Position fields — nothing is saved until the recruiter confirms.
 * Runs the full validation pipeline first: extension, size, magic bytes, antivirus, then confirms
 * the extracted text actually reads as a job description before returning suggested fields. */
trackerRouter.post("/positions/extract", requireHr, uploadForExtraction.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const jdText = await validateAndExtractUpload(req.file.buffer, req.file.originalname);
    const suggested = await extractPositionFields(jdText);
    res.json({ jdText, jdFileName: sanitizeFileName(req.file.originalname), suggested });
  } catch (error) {
    res.status(400).json({ error: extractionErrorMessage(error) });
  }
});

/** Same as /positions/extract, for a recruiter who has the JD as plain text instead of a file —
 * skips the file-specific checks (type/size/magic-bytes/antivirus) but still verifies the pasted
 * text actually reads as a job description. */
trackerRouter.post("/positions/extract-text", requireHr, async (req, res) => {
  const jdText = String(req.body?.text ?? "").trim();
  if (jdText.length < 30) {
    return res.status(400).json({ error: "Paste the full job description text (that looked too short to be one)." });
  }
  try {
    const suggested = await extractPositionFields(jdText);
    res.json({ jdText, jdFileName: null, suggested });
  } catch (error) {
    res.status(400).json({ error: extractionErrorMessage(error) });
  }
});

trackerRouter.patch("/positions/:id", requireHr, async (req, res) => {
  const updated = await updatePosition(Number(req.params.id), req.body ?? {});
  if (!updated) return res.status(404).json({ error: "Position not found" });
  await recordAudit({ actor: actorFor(req), action: "position_updated", entityType: "position", entityId: updated.id, details: updated.position, ipAddress: req.ip });
  // The position's own details (region, notes, linked JD) feed every linked submission's AI
  // fit score — re-score them in the background so this response doesn't wait on N OpenAI calls.
  void rescoreSubmissionsForPosition(updated.id);
  res.json(updated);
});

trackerRouter.delete("/positions/:id", requireHr, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getPositionById(id);
  const deleted = await deletePosition(id);
  if (!deleted) return res.status(404).json({ error: "Position not found" });
  await recordAudit({ actor: actorFor(req), action: "position_deleted", entityType: "position", entityId: id, details: existing?.position ?? null, ipAddress: req.ip });
  res.status(204).end();
});

// ---- Submissions ----

trackerRouter.get("/submissions", requireStaff, async (req, res) => {
  const region = regionFor(req);
  const rows = await listSubmissions(region ? { region } : undefined);
  res.json(await Promise.all(rows.map((s) => enrichSubmissionForRequest(req, s))));
});

trackerRouter.get("/submissions/:id", requireStaff, async (req, res) => {
  const row = await getSubmissionById(Number(req.params.id));
  if (!row) return res.status(404).json({ error: "Submission not found" });
  const region = regionFor(req);
  if (region && row.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  res.json(await enrichSubmissionForRequest(req, row));
});

async function createOneSubmission(req: import("express").Request, body: Record<string, unknown>) {
  const region = regionFor(req);
  // Recruiters can only ever create submissions in their own region, regardless of what the client sends.
  const candidateRegion = region ?? (body.candidateRegion as string | undefined);
  const candidateName = body.candidateName as string | undefined;
  if (!candidateName || !candidateRegion) {
    throw new Error("candidateName and candidateRegion are required");
  }
  return createSubmission({
    ...body,
    candidateName,
    candidateRegion,
    recruiterUserId: (body.recruiterUserId as number | undefined) ?? req.user!.id,
    recruiterOwner: (body.recruiterOwner as string | undefined) ?? req.user!.name,
  } as Parameters<typeof createSubmission>[0]);
}

/** Parses an uploaded resume and proposes Submission fields — nothing is saved until the recruiter
 * confirms. Runs the full validation pipeline first: extension, size, magic bytes, antivirus, then
 * confirms the extracted text actually reads as a resume before returning suggested fields. */
trackerRouter.post("/submissions/extract", requireStaff, uploadForExtraction.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const resumeText = await validateAndExtractUpload(req.file.buffer, req.file.originalname);
    const allowedWorkAuth = (await listItemsByCategory("work_authorization")).map((i) => i.value);
    const suggested = await extractSubmissionFields(resumeText, allowedWorkAuth);
    res.json({
      resumeText,
      resumeFileName: sanitizeFileName(req.file.originalname),
      // Carried through so the eventual create/update call can store the original file for later
      // download — the buffer itself is never written to disk, only into this one JSON response.
      resumeFileBase64: req.file.buffer.toString("base64"),
      resumeFileMime: req.file.mimetype,
      suggested,
    });
  } catch (error) {
    res.status(400).json({ error: extractionErrorMessage(error) });
  }
});

trackerRouter.post("/submissions", requireStaff, async (req, res) => {
  try {
    const created = await createOneSubmission(req, req.body ?? {});
    await recordAudit({ actor: actorFor(req), action: "submission_created", entityType: "submission", entityId: created.id, details: created.candidate_name, ipAddress: req.ip });
    // A submission entered with all its details (region, rate, availability, work auth) gets the
    // same AI fit evaluation as a resume<->JD match, scored against its linked position. Single
    // pair, so it's fast enough to await and return the score immediately.
    if (created.position_id) await scoreSubmissionAgainstPosition(created.id);
    res.status(201).json(await enrichSubmissionForRequest(req, (await getSubmissionById(created.id))!));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

/** Bulk import (e.g. from a pasted/uploaded CSV) — same per-row rules as a single create, partial success allowed. */
trackerRouter.post("/submissions/bulk", requireStaff, async (req, res) => {
  const rows: Array<Record<string, unknown>> = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const errors: Array<{ index: number; error: string }> = [];
  let created = 0;

  for (let i = 0; i < rows.length; i++) {
    try {
      const row = await createOneSubmission(req, rows[i]);
      created++;
      // Scoring N rows synchronously could make a large import take minutes — score in the
      // background (through the shared concurrency limiter) so the response returns immediately;
      // scores fill in over the next several seconds as the UI polls.
      if (row.position_id) void bulkScoreLimit(() => scoreSubmissionAgainstPosition(row.id));
    } catch (error) {
      errors.push({ index: i, error: (error as Error).message });
    }
  }

  await recordAudit({
    actor: actorFor(req),
    action: "submissions_bulk_imported",
    entityType: "submission",
    details: `${created} created, ${errors.length} failed`,
    ipAddress: req.ip,
  });
  res.status(errors.length > 0 && created === 0 ? 400 : 207).json({ created, errors });
});

trackerRouter.patch("/submissions/:id", requireStaff, async (req, res) => {
  const existing = await getSubmissionById(Number(req.params.id));
  if (!existing) return res.status(404).json({ error: "Submission not found" });
  const region = regionFor(req);
  if (region && existing.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });

  const b = { ...(req.body ?? {}) };
  // A recruiter can't move a submission out of their own region.
  if (region) b.candidateRegion = region;

  const updated = await updateSubmission(existing.id, b);
  // A re-uploaded resume on an existing submission — kept out of updateSubmission itself (see
  // attachResumeFile's own comment) so this only ever happens when a new file is actually present.
  if (typeof b.resumeFileBase64 === "string" && b.resumeFileBase64) {
    await attachResumeFile(existing.id, {
      base64: b.resumeFileBase64,
      mime: typeof b.resumeFileMime === "string" ? b.resumeFileMime : null,
      fileName: typeof b.resumeFileName === "string" ? b.resumeFileName : null,
    });
  }
  await recordAudit({ actor: actorFor(req), action: "submission_updated", entityType: "submission", entityId: existing.id, details: existing.candidate_name, ipAddress: req.ip });
  // A separate, structured entry specifically for status transitions — powers the Status History
  // tab (From/To/Changed By/When) without having to parse it back out of the generic "updated"
  // event above, which only ever names the candidate, not what changed.
  if (updated && updated.status !== existing.status) {
    await recordAudit({
      actor: actorFor(req),
      action: "submission_status_changed",
      entityType: "submission",
      entityId: existing.id,
      details: JSON.stringify({ from: existing.status, to: updated.status }),
      ipAddress: req.ip,
    });
  }
  if (updated?.position_id) await scoreSubmissionAgainstPosition(updated.id);
  res.json(await enrichSubmissionForRequest(req, (await getSubmissionById(existing.id))!));
});

/** Recruiters always have this; only HR is ever gated by the toggle (Admin -> Settings), matching
 * the "Override AI screening decisions" permission already surfaced on the Settings page. */
async function requireOverrideAiPermission(req: import("express").Request, res: import("express").Response): Promise<boolean> {
  if (req.user!.role !== "hr") return true;
  const perms = await getHrPermissions();
  if (!perms.override_ai_decisions) {
    res.status(403).json({ error: "Overriding AI screening decisions has been disabled for HR by an administrator." });
    return false;
  }
  return true;
}

/** Manually flips a submission's Selected/Rejected bucket, independent of what the AI score says —
 * the score and reasoning stay on record unchanged, with the override itself appended to the
 * reasoning text and the audit log, so it's always clear a human made this specific call. */
trackerRouter.post("/submissions/:id/override-decision", requireStaff, async (req, res) => {
  if (!(await requireOverrideAiPermission(req, res))) return;
  const id = Number(req.params.id);
  const existing = await getSubmissionById(id);
  if (!existing) return res.status(404).json({ error: "Submission not found" });
  const region = regionFor(req);
  if (region && existing.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  if (existing.ai_score == null) return res.status(400).json({ error: "This candidate hasn't been AI-scored yet — nothing to override." });
  const aboveThreshold = !!req.body?.aboveThreshold;
  const actor = actorFor(req);
  const note = `[Manually overridden to "${aboveThreshold ? "Selected" : "Rejected"}" by ${actor.email} on ${new Date().toLocaleString()}]`;
  await updateSubmissionScore(id, {
    score: existing.ai_score,
    reasoning: existing.ai_reasoning ? `${existing.ai_reasoning}\n\n${note}` : note,
    aboveThreshold,
    details: existing.ai_details,
  });
  await recordAudit({
    actor,
    action: "submission_decision_overridden",
    entityType: "submission",
    entityId: id,
    details: `${existing.candidate_name} -> ${aboveThreshold ? "Selected" : "Rejected"}`,
    ipAddress: req.ip,
  });
  res.json(await enrichSubmissionForRequest(req, (await getSubmissionById(id))!));
});

/** "Re-run Match" — re-scores this submission against its currently-assigned position on demand,
 * rather than waiting for the next edit/save to trigger it automatically. No-op with a clear error
 * if the submission isn't linked to a position yet (nothing to score against). */
trackerRouter.post("/submissions/:id/rescore", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getSubmissionById(id);
  if (!existing) return res.status(404).json({ error: "Submission not found" });
  const region = regionFor(req);
  if (region && existing.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  if (!existing.position_id) return res.status(400).json({ error: "This candidate isn't linked to a position yet — assign one before scoring." });
  await scoreSubmissionAgainstPosition(id);
  await recordAudit({ actor: actorFor(req), action: "submission_rescored", entityType: "submission", entityId: id, details: existing.candidate_name, ipAddress: req.ip });
  res.json(await enrichSubmissionForRequest(req, (await getSubmissionById(id))!));
});

/** Status History tab data — every recorded status transition for this submission, oldest activity
 * last (matches the audit log's own newest-first convention). */
trackerRouter.get("/submissions/:id/history", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getSubmissionById(id);
  if (!existing) return res.status(404).json({ error: "Submission not found" });
  const region = regionFor(req);
  if (region && existing.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  const entries = await listAuditLogForEntity("submission", id);
  res.json(entries.filter((e) => e.action === "submission_status_changed"));
});

/** Recruiters always have this; only HR is ever gated by the toggle (Admin -> Settings), matching
 * the reference this was modeled on ("Allow HR to download resume files from candidate profiles"). */
async function requireDownloadResumesPermission(req: import("express").Request, res: import("express").Response): Promise<boolean> {
  if (req.user!.role !== "hr") return true;
  const perms = await getHrPermissions();
  if (!perms.download_resumes) {
    res.status(403).json({ error: "Downloading resumes has been disabled for HR by an administrator." });
    return false;
  }
  return true;
}

/** Downloads the original resume file exactly as uploaded (not the extracted text). */
trackerRouter.get("/submissions/:id/resume-file", requireStaff, async (req, res) => {
  if (!(await requireDownloadResumesPermission(req, res))) return;
  const id = Number(req.params.id);
  const region = regionFor(req);
  const submission = await getSubmissionById(id);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  if (region && submission.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });

  const file = await getSubmissionResumeFile(id);
  if (!file) return res.status(404).json({ error: "No resume file was attached to this submission" });

  res.setHeader("Content-Type", file.mime || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${(file.fileName || "resume").replace(/"/g, "")}"`);
  res.send(Buffer.from(file.base64, "base64"));
});

/** Assembles everything known about a Position for the AI prompt: its own facts (role type,
 * business area, customer, priority), its notes, and — critically — the actual text of whichever
 * JD it's linked to (library entry if set, else its own quick-attach jd_text), plus mandatory/
 * preferred skills from a linked library JD. Shared by interview-question generation so "the
 * position, the JD, and the position's other details" all genuinely feed the same prompt. */
async function buildPositionContent(position: import("./tracker-db").PositionRow): Promise<string> {
  const linkedJd = await resolveLinkedJdForPosition(position);
  const facts = [
    position.role_type ? `Role Type: ${position.role_type}` : null,
    position.business_area ? `Business Area: ${position.business_area}` : null,
    position.customer ? `Customer: ${position.customer}` : null,
    position.priority ? `Priority: ${position.priority}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    [
      facts,
      position.notes,
      linkedJd?.jd_text,
      linkedJd?.mandatory_skills ? `Mandatory Skills: ${linkedJd.mandatory_skills}` : null,
      linkedJd?.preferred_skills ? `Preferred Skills: ${linkedJd.preferred_skills}` : null,
      position.jd_text,
    ]
      .filter(Boolean)
      .join("\n\n") || "(no further detail provided)"
  );
}

/** Generates (or, if already generated for this exact submission, re-generates) a tailored
 * interview question set for this candidate x their linked position. Requires a position to
 * compare against — there's nothing role-specific to ask about otherwise. Considers the position's
 * own "Interview Instructions" prompt, its linked JD, and its other details together. */
trackerRouter.post("/submissions/:id/interview-questions", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const region = regionFor(req);
  const submission = await getSubmissionById(id);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  if (region && submission.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  if (!submission.position_id) return res.status(400).json({ error: "This submission isn't linked to a position yet — nothing to tailor questions against." });

  const position = await getPositionById(submission.position_id);
  if (!position) return res.status(400).json({ error: "Linked position no longer exists" });

  const positionContent = await buildPositionContent(position);
  const candidateContent =
    submission.resume_text ||
    [submission.current_location, submission.work_authorization, submission.comments].filter(Boolean).join("\n") ||
    "(no further detail provided)";

  try {
    const questions = await generateInterviewQuestions(
      { title: position.position, content: positionContent, instructions: position.interview_prompt || DEFAULT_POSITION_INTERVIEW_PROMPT },
      { name: submission.candidate_name, content: candidateContent }
    );
    const serialized = JSON.stringify(questions);
    await updateInterviewQuestions(id, serialized);
    await recordAudit({ actor: actorFor(req), action: "interview_questions_generated", entityType: "submission", entityId: id, details: submission.candidate_name, ipAddress: req.ip });
    res.json(questions);
  } catch (error) {
    console.error("[interview-questions] Failed:", error);
    res.status(500).json({ error: "Couldn't generate interview questions right now. Please try again." });
  }
});

const EMPTY_QUESTIONS = { technical: [], behavioral: [], roleSpecific: [] };

function parseInterviewQuestions(raw: string | null): InterviewQuestionsShape {
  if (!raw) return EMPTY_QUESTIONS;
  try {
    const parsed = JSON.parse(raw);
    return {
      technical: Array.isArray(parsed.technical) ? parsed.technical : [],
      behavioral: Array.isArray(parsed.behavioral) ? parsed.behavioral : [],
      roleSpecific: Array.isArray(parsed.roleSpecific) ? parsed.roleSpecific : [],
    };
  } catch {
    return EMPTY_QUESTIONS;
  }
}

/** A recruiter/admin's chatbox-style instruction ("add a question about X", "drop question 3", or
 * a pasted ready-made question) applied on top of the already-generated question set — the model
 * folds the instruction in while preserving everything it wasn't asked to touch, then the merged
 * result is saved as the new question set (same storage as a full generate/regenerate). */
trackerRouter.post("/submissions/:id/interview-questions/refine", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const region = regionFor(req);
  const submission = await getSubmissionById(id);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  if (region && submission.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });

  const instruction = String(req.body?.instruction ?? "").trim();
  if (!instruction) return res.status(400).json({ error: "Enter an instruction first." });

  const existing = parseInterviewQuestions(submission.interview_questions);
  const position = submission.position_id ? await getPositionById(submission.position_id) : null;

  try {
    const questions = await refineInterviewQuestions(existing, instruction, {
      positionTitle: position?.position ?? null,
      candidateName: submission.candidate_name,
    });
    await updateInterviewQuestions(id, JSON.stringify(questions));
    await recordAudit({
      actor: actorFor(req),
      action: "interview_questions_refined",
      entityType: "submission",
      entityId: id,
      details: instruction.slice(0, 200),
      ipAddress: req.ip,
    });
    res.json(questions);
  } catch (error) {
    console.error("[interview-questions/refine] Failed:", error);
    res.status(500).json({ error: "Couldn't apply that instruction right now. Please try again." });
  }
});

/** Saves a recruiter/admin's own hand-edits to the question list directly — no AI call. The
 * companion to generate/refine: those two produce a question set, this is how a manual tweak
 * (fixing wording, reordering, deleting a question outright) gets persisted. */
trackerRouter.patch("/submissions/:id/interview-questions", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const region = regionFor(req);
  const submission = await getSubmissionById(id);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  if (region && submission.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });

  const body = req.body ?? {};
  const questions: InterviewQuestionsShape = {
    technical: Array.isArray(body.technical) ? body.technical.map(String).filter((s: string) => s.trim()) : [],
    behavioral: Array.isArray(body.behavioral) ? body.behavioral.map(String).filter((s: string) => s.trim()) : [],
    roleSpecific: Array.isArray(body.roleSpecific) ? body.roleSpecific.map(String).filter((s: string) => s.trim()) : [],
  };

  await updateInterviewQuestions(id, JSON.stringify(questions));
  await recordAudit({ actor: actorFor(req), action: "interview_questions_edited", entityType: "submission", entityId: id, details: submission.candidate_name, ipAddress: req.ip });
  res.json(questions);
});

/** Streams a Sailotech-branded candidate resume PDF — every candidate's own resume (however it was
 * originally formatted) gets normalized into the same fixed Sailotech section layout via AI when
 * extracted resume text is on file, or built directly from the structured profile fields when it
 * isn't. This is the standardized format sent to end customers. */
trackerRouter.get("/submissions/:id/branded-resume", requireStaff, async (req, res) => {
  if (!(await requireDownloadResumesPermission(req, res))) return;
  const id = Number(req.params.id);
  const region = regionFor(req);
  const submission = await getSubmissionById(id);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  if (region && submission.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });

  try {
    // The AI reformatting call is the slow part of this download (10-30+ seconds for a detailed
    // resume) — cache its output against a hash of whatever it was built from, so re-downloading
    // the same candidate's resume without any underlying change is instant instead of re-running
    // the full call every time. Only actually recomputes when resume_text (or the structured
    // fallback fields) changed since the last cached run.
    const sourceHash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          resumeText: submission.resume_text,
          currentEmployer: submission.current_employer,
          totalExperience: submission.total_experience,
          education: submission.education,
          skills: submission.skills,
          certifications: submission.certifications,
          comments: submission.comments,
        })
      )
      .digest("hex");

    let format;
    if (submission.sailotech_resume_format && submission.sailotech_resume_format_hash === sourceHash) {
      format = JSON.parse(submission.sailotech_resume_format);
    } else {
      format = submission.resume_text
        ? await formatSailotechResume(submission.resume_text)
        : fallbackSailotechResumeFormat({
            currentEmployer: submission.current_employer,
            totalExperience: submission.total_experience,
            education: submission.education,
            skills: submission.skills,
            certifications: submission.certifications,
            comments: submission.comments,
          });
      await cacheSailotechResumeFormat(id, JSON.stringify(format), sourceHash);
    }
    const settings = await getAppSettings();
    const logo = settings.logo_base64 ? { buffer: Buffer.from(settings.logo_base64, "base64"), mime: settings.logo_mime ?? "image/png" } : null;
    const buffer = await buildSailotechResumePdf({
      candidateName: submission.candidate_name,
      currentLocation: submission.current_location,
      format,
      logo,
    });
    await recordAudit({ actor: actorFor(req), action: "branded_resume_downloaded", entityType: "submission", entityId: id, details: submission.candidate_name, ipAddress: req.ip });
    const safeName = submission.candidate_name.trim().replace(/\s+/g, "_").replace(/[\\/:*?"<>|]+/g, "") || "candidate";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}_Sailotech.pdf"`);
    res.send(buffer);
  } catch (error) {
    console.error("[branded-resume] Failed:", error);
    res.status(500).json({ error: "Couldn't generate the branded profile right now. Please try again." });
  }
});

const BREAKDOWN_LABELS: Record<string, string> = {
  mandatorySkills: "Mandatory Skills Match",
  preferredSkills: "Preferred Skills Match",
  experienceEducation: "Experience & Education",
  domainExpertise: "Domain Expertise",
};

/** Downloadable PDF counterpart to the on-screen Scorecard — same Match Score, AI Recommendation,
 * Strengths/Gaps, and Scoring Breakdown data the candidate detail page already shows live. */
trackerRouter.get("/submissions/:id/ai-score-report", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const region = regionFor(req);
  const submission = await getSubmissionById(id);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  if (region && submission.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  if (submission.ai_score == null) return res.status(400).json({ error: "This candidate hasn't been AI-scored yet — nothing to report." });

  const position = submission.position_id ? await getPositionById(submission.position_id) : null;

  let strengths: string[] = [];
  let gaps: string[] = [];
  let breakdown: AiScoreReportData["breakdown"] = [];
  let threshold = 75;
  if (submission.ai_details) {
    try {
      const parsed = JSON.parse(submission.ai_details) as {
        strengths?: string[];
        gaps?: string[];
        breakdown?: Record<string, { score: number; evidence: string }>;
        weights?: Record<string, number>;
        threshold?: number;
      };
      strengths = parsed.strengths ?? [];
      gaps = parsed.gaps ?? [];
      threshold = parsed.threshold ?? threshold;
      breakdown = Object.entries(parsed.breakdown ?? {}).map(([key, val]) => ({
        label: BREAKDOWN_LABELS[key] ?? key,
        score: val.score,
        weight: parsed.weights?.[key] ?? 0,
        evidence: val.evidence,
      }));
    } catch {
      // ai_details wasn't valid JSON (shouldn't happen, but the PDF just omits the breakdown rather than 500ing)
    }
  }

  try {
    const buffer = await buildAiScoreReportPdf({
      candidateName: submission.candidate_name,
      positionTitle: position?.position ?? null,
      score: submission.ai_score,
      threshold,
      aboveThreshold: !!submission.ai_above_threshold,
      reasoning: submission.ai_reasoning,
      scoredAt: submission.ai_scored_at,
      strengths,
      gaps,
      breakdown,
      generatedBy: actorFor(req).email,
    });
    await recordAudit({ actor: actorFor(req), action: "ai_score_report_downloaded", entityType: "submission", entityId: id, details: submission.candidate_name, ipAddress: req.ip });
    const safeName = submission.candidate_name.replace(/[\\/:*?"<>|]+/g, "_") || "candidate";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="AI Score Report - ${safeName}.pdf"`);
    res.send(buffer);
  } catch (error) {
    console.error("[ai-score-report] Failed:", error);
    res.status(500).json({ error: "Couldn't generate the AI Score Report right now. Please try again." });
  }
});

trackerRouter.delete("/submissions/:id", requireStaff, async (req, res) => {
  const existing = await getSubmissionById(Number(req.params.id));
  if (!existing) return res.status(404).json({ error: "Submission not found" });
  const region = regionFor(req);
  if (region && existing.candidate_region !== region) return res.status(403).json({ error: "Not authorized for this region" });
  await deleteSubmission(existing.id);
  await recordAudit({ actor: actorFor(req), action: "submission_deleted", entityType: "submission", entityId: existing.id, details: existing.candidate_name, ipAddress: req.ip });
  res.status(204).end();
});

/** Pre-fills a new submission from an already AI-matched candidate/JD pair. */
trackerRouter.get("/submissions/prefill/from-match/:matchId", requireStaff, async (req, res) => {
  const match = await getMatchById(Number(req.params.matchId));
  if (!match) return res.status(404).json({ error: "Match not found" });
  const [candidate, job, positions] = await Promise.all([
    getCandidateById(match.candidate_id),
    getJobDescriptionById(match.job_id),
    listPositions(),
  ]);
  const linkedPosition = positions.find((p) => p.job_id === match.job_id);

  res.json({
    matchId: match.id,
    candidateId: match.candidate_id,
    candidateName: candidate?.name || candidate?.file_name || "",
    email: candidate?.email || "",
    phone: candidate?.phone || "",
    jobTitle: job?.title ?? null,
    positionId: linkedPosition?.id ?? null,
    defaultRegion: regionFor(req),
  });
});

// ---- Lists (lookups) ----

trackerRouter.get("/lists", async (_req, res) => {
  const items = await listAllListItems();
  const grouped: Record<string, typeof items> = {};
  for (const item of items) {
    (grouped[item.category] ??= []).push(item);
  }
  res.json(grouped);
});

trackerRouter.post("/lists", requireRole("admin"), async (req, res) => {
  const b = req.body ?? {};
  if (!b.category || !b.value) return res.status(400).json({ error: "category and value are required" });
  const created = await createListItem(b);
  await recordAudit({ actor: actorFor(req), action: "list_item_created", entityType: "list_item", entityId: created.id, details: `${created.category}: ${created.value}`, ipAddress: req.ip });
  res.status(201).json(created);
});

trackerRouter.patch("/lists/:id", requireRole("admin"), async (req, res) => {
  const updated = await updateListItem(Number(req.params.id), req.body ?? {});
  if (!updated) return res.status(404).json({ error: "List item not found" });
  await recordAudit({ actor: actorFor(req), action: "list_item_updated", entityType: "list_item", entityId: updated.id, details: `${updated.category}: ${updated.value}`, ipAddress: req.ip });
  res.json(updated);
});

trackerRouter.delete("/lists/:id", requireRole("admin"), async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await listAllListItems()).find((i) => i.id === id);
  const deleted = await deleteListItem(id);
  if (!deleted) return res.status(404).json({ error: "List item not found" });
  await recordAudit({ actor: actorFor(req), action: "list_item_deleted", entityType: "list_item", entityId: id, details: existing ? `${existing.category}: ${existing.value}` : null, ipAddress: req.ip });
  res.status(204).end();
});

// ---- Users (Admin manages accounts; HR gets read-only access for the
// Recruiter/Owner picker on Submissions — it needs names, not the ability to
// create/edit/delete accounts). ----

function publicUser(u: Awaited<ReturnType<typeof getUserById>>) {
  return u ? { id: u.id, email: u.email, name: u.name, role: u.role } : undefined;
}

trackerRouter.get("/users", requireRole("hr", "admin"), async (_req, res) => {
  res.json((await listUsers()).map((u) => publicUser(u)));
});

trackerRouter.post("/users", requireRole("admin"), async (req, res) => {
  const { email, password, name, role } = req.body ?? {};
  if (!email || !password || !name || !role) {
    return res.status(400).json({ error: "email, password, name, and role are required" });
  }
  if (await getUserByEmail(email)) return res.status(400).json({ error: "A user with that email already exists" });
  const created = await createUser({ email, password, name, role });
  await recordAudit({ actor: actorFor(req), action: "user_created", entityType: "user", entityId: created.id, details: `${created.email} (${created.role})`, ipAddress: req.ip });
  res.status(201).json(publicUser(created));
});

trackerRouter.patch("/users/:id", requireRole("admin"), async (req, res) => {
  const id = Number(req.params.id);
  const before = await getUserById(id);
  const updated = await updateUser(id, req.body ?? {});
  if (!updated) return res.status(404).json({ error: "User not found" });

  // Role changes and password resets are the two most security-sensitive things an admin can do
  // to another account — worth their own distinct, searchable audit action rather than a generic
  // "user_updated" that reads the same as an unrelated name edit.
  if (req.body?.password) {
    await recordAudit({ actor: actorFor(req), action: "user_password_reset", entityType: "user", entityId: id, details: updated.email, ipAddress: req.ip });
  }
  if (req.body?.role && before && req.body.role !== before.role) {
    await recordAudit({ actor: actorFor(req), action: "user_role_changed", entityType: "user", entityId: id, details: `${updated.email}: ${before.role} -> ${updated.role}`, ipAddress: req.ip });
  }
  if (!req.body?.password && !(req.body?.role && before && req.body.role !== before.role)) {
    await recordAudit({ actor: actorFor(req), action: "user_updated", entityType: "user", entityId: id, details: updated.email, ipAddress: req.ip });
  }
  res.json(publicUser(updated));
});

trackerRouter.delete("/users/:id", requireRole("admin"), async (req, res) => {
  if (req.user!.id === Number(req.params.id)) {
    return res.status(400).json({ error: "You can't delete your own account" });
  }
  const id = Number(req.params.id);
  const existing = await getUserById(id);
  const deleted = await deleteUser(id);
  if (!deleted) return res.status(404).json({ error: "User not found" });
  await recordAudit({ actor: actorFor(req), action: "user_deleted", entityType: "user", entityId: id, details: existing?.email ?? null, ipAddress: req.ip });
  res.status(204).end();
});

// ---- Audit Log (Admin-only — a record of who did what, not a config screen) ----

trackerRouter.get("/audit-log", requireRole("admin"), async (_req, res) => {
  res.json(await listAuditLog());
});

// ---- Data Retention (HR-only, like Positions/Submissions themselves — this purges exactly those
// two tables, so it stays in the same hands that manage the underlying records. Manual-only by
// design: nothing is ever deleted on a schedule, only when someone here explicitly asks for a
// preview and then confirms it.) ----

function parseRetentionMonths(value: unknown): number {
  const months = Number(value);
  if (!Number.isFinite(months) || months < 1) {
    throw new Error("months must be a positive number");
  }
  return Math.floor(months);
}

trackerRouter.get("/data-retention/preview", requireHr, async (req, res) => {
  try {
    const months = parseRetentionMonths(req.query.months);
    res.json(await countPurgeCandidates(months));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

trackerRouter.post("/data-retention/purge", requireHr, async (req, res) => {
  try {
    const months = parseRetentionMonths(req.body?.months);
    const result = await purgeOldRecords(months);
    await recordAudit({
      actor: actorFor(req),
      action: "data_retention_purged",
      details: `Deleted ${result.submissions} submission(s) and ${result.positions} position(s) older than ${months} month(s) (Rejected/Withdrawn/Closed only)`,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

// ---- Dashboard ----

const INTERNAL_ONLY_STATUSES = new Set(["New", "Internal Screening", "Ready to Submit"]);
const INTERVIEW_STATUSES = new Set(["Interview Scheduled", "Interview 1 Complete", "Interview 2 Complete", "Final Interview"]);
const OFFER_STATUSES = new Set(["Offer Extended", "Selected"]);
const REGIONS = ["Nearshore", "EU", "US", "India"];

// Every candidate_status value collapsed into one of 7 pipeline stages, for the Position Status
// chart — a coarser view than the raw status list, matching the stage pills recruiters filter by.
// Covers all 16 seeded candidate_status values; any future custom status not listed here falls
// back to "Closed" (the stageForStatus default) rather than silently vanishing from every count.
const STAGE_ORDER = ["Screening", "Submitted", "Interview", "Offer/Hold", "Selected", "Joined", "Closed"] as const;
const STAGE_BUCKETS: Record<(typeof STAGE_ORDER)[number], string[]> = {
  Screening: ["New", "Internal Screening", "Ready to Submit"],
  Submitted: ["Submitted to Customer", "Customer Review"],
  Interview: ["Interview Scheduled", "Interview 1 Complete", "Interview 2 Complete", "Final Interview"],
  "Offer/Hold": ["On Hold", "Offer Extended"],
  Selected: ["Selected"],
  Joined: ["Joined"],
  Closed: ["Rejected", "Withdrawn", "Closed"],
};
const STATUS_TO_STAGE = new Map<string, (typeof STAGE_ORDER)[number]>();
for (const stage of STAGE_ORDER) {
  for (const status of STAGE_BUCKETS[stage]) STATUS_TO_STAGE.set(status, stage);
}
function stageForStatus(status: string): (typeof STAGE_ORDER)[number] {
  return STATUS_TO_STAGE.get(status) ?? "Closed";
}
function emptyStageTotals(): Record<string, number> {
  return Object.fromEntries(STAGE_ORDER.map((s) => [s, 0]));
}

trackerRouter.get("/tracker/dashboard", requireStaff, async (req, res) => {
  const region = regionFor(req);
  const [submissions, positions] = await Promise.all([listSubmissions(region ? { region } : undefined), listPositions()]);

  const customerPipeline = submissions.filter((s) => !INTERNAL_ONLY_STATUSES.has(s.status) && !CLOSED_STATUSES.has(s.status)).length;
  const interviews = submissions.filter((s) => INTERVIEW_STATUSES.has(s.status)).length;

  const followUpWorkload = { Overdue: 0, "Due Today": 0, "Due Soon": 0, "On Track": 0, "No Date": 0, Closed: 0 };
  for (const s of submissions) {
    followUpWorkload[computeFollowUpHealth(s.status, s.follow_up_date)]++;
  }

  const statusPipeline: Record<string, number> = {};
  for (const s of submissions) statusPipeline[s.status] = (statusPipeline[s.status] ?? 0) + 1;

  const positionCoverage = positions.map((p) => {
    const posSubs = submissions.filter((s) => s.position_id === p.id);
    return {
      positionId: p.id,
      positionCode: p.position_code,
      position: p.position,
      preferredRegion1: p.preferred_region_1,
      preferredRegion2: p.preferred_region_2,
      openings: p.openings,
      target: p.target_submissions,
      total: posSubs.length,
      customerPipeline: posSubs.filter((s) => !INTERNAL_ONLY_STATUSES.has(s.status) && !CLOSED_STATUSES.has(s.status)).length,
      interviews: posSubs.filter((s) => INTERVIEW_STATUSES.has(s.status)).length,
      offerSelected: posSubs.filter((s) => OFFER_STATUSES.has(s.status)).length,
      joined: posSubs.filter((s) => s.status === "Joined").length,
      gapToTarget: p.target_submissions - posSubs.length,
    };
  });

  const regionBreakdown = positions.map((p) => {
    const posSubs = submissions.filter((s) => s.position_id === p.id);
    const byRegion: Record<string, number> = { Nearshore: 0, EU: 0, US: 0, India: 0 };
    for (const s of posSubs) {
      if (s.candidate_region in byRegion) byRegion[s.candidate_region]++;
    }
    return { position: p.position, ...byRegion, total: posSubs.length };
  });

  // Position Status: per-position, per-region, per-stage submission counts — the one payload the
  // Dashboard's interactive stage/region-filtered chart needs, so every filter/toggle/drill-down
  // click resolves client-side with no extra round trip.
  const stageTotals = emptyStageTotals();
  for (const s of submissions) stageTotals[stageForStatus(s.status)]++;

  const positionStatus = positions
    .map((p) => {
      const posSubs = submissions.filter((s) => s.position_id === p.id);
      const totals = emptyStageTotals();
      const regions: Record<string, Record<string, number>> = {};
      for (const s of posSubs) {
        const stage = stageForStatus(s.status);
        totals[stage]++;
        const region = s.candidate_region;
        if (!regions[region]) regions[region] = emptyStageTotals();
        regions[region][stage]++;
      }
      return {
        positionId: p.id,
        positionCode: p.position_code,
        position: p.position,
        total: posSubs.length,
        totals,
        regions,
      };
    })
    .filter((p) => p.total > 0)
    .sort((a, b) => b.total - a.total);

  // Per-recruiter productivity — grouped by the recruiter_owner name already denormalized onto
  // each submission, so this needs no extra join. HR sees every recruiter; a recruiter role only
  // ever sees their own region's submissions to begin with (region is already applied above), so
  // this naturally shows just themself.
  const recruiterStats = new Map<string, { totalProfiles: number; submissions: number; selected: number; scoreSum: number; scoreCount: number }>();
  for (const s of submissions) {
    const owner = s.recruiter_owner || "Unassigned";
    const entry = recruiterStats.get(owner) ?? { totalProfiles: 0, submissions: 0, selected: 0, scoreSum: 0, scoreCount: 0 };
    entry.totalProfiles++;
    if (!INTERNAL_ONLY_STATUSES.has(s.status)) entry.submissions++;
    if (OFFER_STATUSES.has(s.status) || s.status === "Joined") entry.selected++;
    if (s.ai_score != null) {
      entry.scoreSum += s.ai_score;
      entry.scoreCount++;
    }
    recruiterStats.set(owner, entry);
  }
  const recruiterPerformance = Array.from(recruiterStats.entries())
    .map(([recruiter, e]) => ({
      recruiter,
      totalProfiles: e.totalProfiles,
      submissions: e.submissions,
      selected: e.selected,
      avgScore: e.scoreCount > 0 ? Math.round(e.scoreSum / e.scoreCount) : null,
    }))
    .sort((a, b) => b.totalProfiles - a.totalProfiles);

  res.json({
    scope: region ?? "all",
    stats: {
      totalSubmissions: submissions.length,
      customerPipeline,
      interviews,
      overdueFollowUps: followUpWorkload.Overdue,
      // KPI-card metrics (Dashboard's top row): how far the pipeline has progressed, not just raw counts.
      pastScreening: submissions.length - stageTotals.Screening,
      selectedOrJoined: stageTotals.Selected + stageTotals.Joined,
      joined: stageTotals.Joined,
      openPositions: positions.filter((p) => p.position_status === "Open").length,
      filledPositions: positionCoverage.filter((p) => p.joined >= p.openings && p.openings > 0).length,
    },
    positionCoverage,
    regionBreakdown,
    positionStatus,
    stageTotals,
    stageOrder: STAGE_ORDER,
    statusPipeline,
    followUpWorkload,
    regions: REGIONS,
    recruiterPerformance,
  });
});

// ---- Scoring Models (the active AI scoring rubric — Admin-only to edit, but staff can read the
// global threshold to prefill a sensible default when drafting a JD Library entry) ----

trackerRouter.get("/scoring-config", requireAuth, async (_req, res) => {
  res.json(await getScoringConfig());
});

trackerRouter.patch("/scoring-config", requireRole("admin"), async (req, res) => {
  try {
    const updated = await updateScoringConfig(req.body ?? {});
    await recordAudit({ actor: actorFor(req), action: "scoring_config_updated", entityType: "scoring_config", ipAddress: req.ip });
    res.json(updated);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

// ---- Currencies (readable by staff for the rate/currency dropdown; Admin manages exchange rates) ----

trackerRouter.get("/currencies", requireAuth, async (_req, res) => {
  res.json(await listCurrencies());
});

trackerRouter.post("/currencies", requireRole("admin"), async (req, res) => {
  const b = req.body ?? {};
  if (!b.code || !b.name || !b.symbol) return res.status(400).json({ error: "code, name, and symbol are required" });
  const created = await createCurrency(b);
  await recordAudit({ actor: actorFor(req), action: "currency_created", entityType: "currency", entityId: created.id, details: created.code, ipAddress: req.ip });
  res.status(201).json(created);
});

trackerRouter.patch("/currencies/:id", requireRole("admin"), async (req, res) => {
  const updated = await updateCurrency(Number(req.params.id), req.body ?? {});
  if (!updated) return res.status(404).json({ error: "Currency not found" });
  await recordAudit({ actor: actorFor(req), action: "currency_updated", entityType: "currency", entityId: updated.id, details: updated.code, ipAddress: req.ip });
  res.json(updated);
});

trackerRouter.delete("/currencies/:id", requireRole("admin"), async (req, res) => {
  const id = Number(req.params.id);
  const deleted = await deleteCurrency(id);
  if (!deleted) return res.status(404).json({ error: "Currency not found" });
  await recordAudit({ actor: actorFor(req), action: "currency_deleted", entityType: "currency", entityId: id, ipAddress: req.ip });
  res.status(204).end();
});

// ---- App Settings (Admin-only) ----

trackerRouter.get("/settings", requireRole("admin"), async (_req, res) => {
  res.json(await getAppSettings());
});

trackerRouter.patch("/settings", requireRole("admin"), async (req, res) => {
  const updated = await updateAppSettings(req.body ?? {});
  await recordAudit({ actor: actorFor(req), action: "settings_updated", entityType: "app_settings", ipAddress: req.ip });
  res.json(updated);
});

// ---- HR Permissions (staff can read what they're allowed to do; Admin edits) ----

trackerRouter.get("/hr-permissions", requireAuth, async (_req, res) => {
  res.json(await getHrPermissions());
});

trackerRouter.patch("/hr-permissions", requireRole("admin"), async (req, res) => {
  const updated = await updateHrPermissions(req.body ?? {});
  await recordAudit({ actor: actorFor(req), action: "hr_permissions_updated", entityType: "hr_permissions", ipAddress: req.ip });
  res.json(updated);
});

// ---- JD Library (a reusable, versioned Job Description — separate from a Position's own quick-attach JD) ----

async function requireCreateJdsPermission(req: import("express").Request, res: import("express").Response): Promise<boolean> {
  if (req.user!.role === "admin") return true; // admin isn't gated by HR's own permission toggles
  const perms = await getHrPermissions();
  if (!perms.create_jds) {
    res.status(403).json({ error: "Creating Job Descriptions has been disabled for HR by an administrator." });
    return false;
  }
  return true;
}

trackerRouter.get("/jd-library", requireStaff, async (_req, res) => {
  const entries = await listJdLibrary();
  res.json(
    await Promise.all(
      entries.map(async (e) => ({
        ...e,
        position: e.position_id ? await getPositionById(e.position_id) : null,
      }))
    )
  );
});

trackerRouter.get("/jd-library/:id", requireStaff, async (req, res) => {
  const entry = await getJdLibraryById(Number(req.params.id));
  if (!entry) return res.status(404).json({ error: "JD not found" });
  res.json({ ...entry, position: entry.position_id ? await getPositionById(entry.position_id) : null });
});

/** Parses an uploaded/pasted JD into a library entry's structured "Key Criteria" — mandatory vs.
 * preferred skills, education, and experience — same validation pipeline as /positions/extract,
 * but a dedicated extraction (extractJdCriteria) tuned for the JD Library's own field set. */
trackerRouter.post("/jd-library/extract", requireHr, uploadForExtraction.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const jdText = await validateAndExtractUpload(req.file.buffer, req.file.originalname);
    const suggested = await extractJdCriteria(jdText);
    res.json({ jdText, suggested });
  } catch (error) {
    res.status(400).json({ error: extractionErrorMessage(error) });
  }
});

/** Same extraction as above, but for pasted text — no file, no antivirus/size pipeline needed. */
trackerRouter.post("/jd-library/extract-text", requireHr, async (req, res) => {
  const text = String(req.body?.text ?? "");
  if (!text.trim()) return res.status(400).json({ error: "text is required" });
  try {
    const suggested = await extractJdCriteria(text);
    res.json({ jdText: text, suggested });
  } catch (error) {
    res.status(400).json({ error: extractionErrorMessage(error) });
  }
});

trackerRouter.post("/jd-library", requireHr, async (req, res) => {
  if (!(await requireCreateJdsPermission(req, res))) return;
  const b = req.body ?? {};
  if (!b.title) return res.status(400).json({ error: "title is required" });
  const created = await createJdLibraryEntry(b);
  await recordAudit({ actor: actorFor(req), action: "jd_library_created", entityType: "jd_library", entityId: created.id, details: created.title, ipAddress: req.ip });
  res.status(201).json(created);
});

trackerRouter.patch("/jd-library/:id", requireHr, async (req, res) => {
  if (!(await requireCreateJdsPermission(req, res))) return;
  const updated = await updateJdLibraryEntry(Number(req.params.id), req.body ?? {});
  if (!updated) return res.status(404).json({ error: "JD not found" });
  await recordAudit({ actor: actorFor(req), action: "jd_library_updated", entityType: "jd_library", entityId: updated.id, details: updated.title, ipAddress: req.ip });
  res.json(updated);
});

trackerRouter.delete("/jd-library/:id", requireHr, async (req, res) => {
  const id = Number(req.params.id);
  const deleted = await deleteJdLibraryEntry(id);
  if (!deleted) return res.status(404).json({ error: "JD not found" });
  await recordAudit({ actor: actorFor(req), action: "jd_library_deleted", entityType: "jd_library", entityId: id, ipAddress: req.ip });
  res.status(204).end();
});

/** Generates (or regenerates) this JD's generic interview question bank — for the role in
 * general, cached on the row so re-opening the tab doesn't re-spend an OpenAI call every time. */
trackerRouter.post("/jd-library/:id/interview-questions", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const entry = await getJdLibraryById(id);
  if (!entry) return res.status(404).json({ error: "JD not found" });
  if (!entry.jd_text) return res.status(400).json({ error: "This JD has no description text yet — add one before generating interview questions." });
  try {
    const questions = await generateJdInterviewQuestions({ title: entry.title, content: entry.jd_text });
    const json = JSON.stringify(questions);
    await updateJdInterviewQuestions(id, json);
    await recordAudit({ actor: actorFor(req), action: "jd_interview_questions_generated", entityType: "jd_library", entityId: id, details: entry.title, ipAddress: req.ip });
    res.json(questions);
  } catch (error) {
    res.status(400).json({ error: extractionErrorMessage(error) });
  }
});

/** Same chatbox-style refine as the submission-level version: applies a recruiter's free-text
 * instruction on top of this JD's already-generated question bank, keeping everything the
 * instruction doesn't touch. */
trackerRouter.post("/jd-library/:id/interview-questions/refine", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const entry = await getJdLibraryById(id);
  if (!entry) return res.status(404).json({ error: "JD not found" });

  const instruction = String(req.body?.instruction ?? "").trim();
  if (!instruction) return res.status(400).json({ error: "Enter an instruction first." });

  const existing = parseInterviewQuestions(entry.interview_questions);
  try {
    const questions = await refineInterviewQuestions(existing, instruction, { positionTitle: entry.title, candidateName: null });
    await updateJdInterviewQuestions(id, JSON.stringify(questions));
    await recordAudit({
      actor: actorFor(req),
      action: "jd_interview_questions_refined",
      entityType: "jd_library",
      entityId: id,
      details: instruction.slice(0, 200),
      ipAddress: req.ip,
    });
    res.json(questions);
  } catch (error) {
    console.error("[jd-library/interview-questions/refine] Failed:", error);
    res.status(500).json({ error: "Couldn't apply that instruction right now. Please try again." });
  }
});

/** Saves a recruiter/admin's own hand-edits to this JD's question bank directly — no AI call. */
trackerRouter.patch("/jd-library/:id/interview-questions", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const entry = await getJdLibraryById(id);
  if (!entry) return res.status(404).json({ error: "JD not found" });

  const body = req.body ?? {};
  const questions: InterviewQuestionsShape = {
    technical: Array.isArray(body.technical) ? body.technical.map(String).filter((s: string) => s.trim()) : [],
    behavioral: Array.isArray(body.behavioral) ? body.behavioral.map(String).filter((s: string) => s.trim()) : [],
    roleSpecific: Array.isArray(body.roleSpecific) ? body.roleSpecific.map(String).filter((s: string) => s.trim()) : [],
  };

  await updateJdInterviewQuestions(id, JSON.stringify(questions));
  await recordAudit({ actor: actorFor(req), action: "jd_interview_questions_edited", entityType: "jd_library", entityId: id, details: entry.title, ipAddress: req.ip });
  res.json(questions);
});

/** Real create/update/delete history for this JD, drawn from the audit log — not a fabricated
 * version list. */
trackerRouter.get("/jd-library/:id/history", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const entry = await getJdLibraryById(id);
  if (!entry) return res.status(404).json({ error: "JD not found" });
  res.json(await listAuditLogForEntity("jd_library", id));
});

// ---- Interviews (structured record — round, schedule, interviewer(s), status, feedback) ----

/** Every interview belongs to a submission, which carries the region check — same pattern as the
 * resume-file/branded-resume routes: fetch the submission first, enforce region, then act. */
async function submissionForInterviewAccess(req: import("express").Request, submissionId: number) {
  const submission = await getSubmissionById(submissionId);
  if (!submission) return { submission: null, error: "Submission not found", status: 404 } as const;
  const region = regionFor(req);
  if (region && submission.candidate_region !== region) return { submission: null, error: "Not authorized for this region", status: 403 } as const;
  return { submission, error: null, status: 200 } as const;
}

trackerRouter.get("/interviews", requireStaff, async (req, res) => {
  const region = regionFor(req);
  const all = await listInterviews();
  if (!region) return res.json(all); // HR sees every region

  // Recruiters only see interviews for submissions in their own region.
  const scoped = await Promise.all(
    all.map(async (i) => {
      const submission = await getSubmissionById(i.submission_id);
      return submission && submission.candidate_region === region ? i : null;
    })
  );
  res.json(scoped.filter((i): i is NonNullable<typeof i> => i !== null));
});

trackerRouter.get("/submissions/:id/interviews", requireStaff, async (req, res) => {
  const { submission, error, status } = await submissionForInterviewAccess(req, Number(req.params.id));
  if (!submission) return res.status(status).json({ error });
  res.json(await listInterviewsForSubmission(submission.id));
});

trackerRouter.post("/interviews", requireStaff, async (req, res) => {
  const b = req.body ?? {};
  const submissionId = Number(b.submissionId);
  const { submission, error, status } = await submissionForInterviewAccess(req, submissionId);
  if (!submission) return res.status(status).json({ error });
  if (!b.round) return res.status(400).json({ error: "round is required" });
  const created = await createInterview({ ...b, submissionId });
  await recordAudit({ actor: actorFor(req), action: "interview_scheduled", entityType: "interview", entityId: created.id, details: `${submission.candidate_name} — ${created.round}`, ipAddress: req.ip });
  res.status(201).json(created);
});

trackerRouter.patch("/interviews/:id", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getInterviewById(id);
  if (!existing) return res.status(404).json({ error: "Interview not found" });
  const { submission, error, status } = await submissionForInterviewAccess(req, existing.submission_id);
  if (!submission) return res.status(status).json({ error });
  const updated = await updateInterview(id, req.body ?? {});
  await recordAudit({ actor: actorFor(req), action: "interview_updated", entityType: "interview", entityId: id, details: submission.candidate_name, ipAddress: req.ip });
  res.json(updated);
});

trackerRouter.delete("/interviews/:id", requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getInterviewById(id);
  if (!existing) return res.status(404).json({ error: "Interview not found" });
  const { submission, error, status } = await submissionForInterviewAccess(req, existing.submission_id);
  if (!submission) return res.status(status).json({ error });
  await deleteInterview(id);
  await recordAudit({ actor: actorFor(req), action: "interview_deleted", entityType: "interview", entityId: id, details: submission.candidate_name, ipAddress: req.ip });
  res.status(204).end();
});

// ---- Report Builder ----
// "Scheduled Reports" (automated recurring delivery) from the reference app is NOT implemented —
// this app has no outbound email/SMTP capability at all, and building that is a separate project.
// On-demand generate-and-download, covering the reference's report types, is what's here.

const REPORT_DATE_RANGES: Record<string, number | null> = {
  "7": 7,
  "30": 30,
  "90": 90,
  all: null,
};

function withinRange(dateStr: string | null, days: number | null): boolean {
  if (days === null) return true;
  if (!dateStr) return false;
  const cutoff = Date.now() - days * 86400000;
  return new Date(dateStr).getTime() >= cutoff;
}

trackerRouter.get("/reports/generate", requireStaff, async (req, res) => {
  const type = String(req.query.type ?? "positions");
  const daysParam = String(req.query.days ?? "30");
  const days = daysParam in REPORT_DATE_RANGES ? REPORT_DATE_RANGES[daysParam] : 30;
  const region = regionFor(req);
  const rangeLabel = days === null ? "All Time" : `Last ${days} Days`;

  try {
    let title: string;
    let columns: ReportColumn[];
    let rows: Array<Record<string, unknown>>;

    if (type === "submissions") {
      title = "Submissions Summary";
      const all = (await listSubmissions(region ? { region } : undefined)).filter((s) => withinRange(s.updated_at, days));
      const withPosition = await Promise.all(all.map((s) => enrichSubmissionForRequest(req, s)));
      columns = [
        { header: "Code", width: 80, get: (r) => String(r.submission_code ?? "") },
        { header: "Candidate", width: 150, get: (r) => String(r.candidate_name ?? "") },
        { header: "Position", width: 180, get: (r) => String((r.position as { position?: string } | null)?.position ?? "—") },
        { header: "Region", width: 80, get: (r) => String(r.candidate_region ?? "") },
        { header: "Status", width: 130, get: (r) => String(r.status ?? "") },
        { header: "AI Score", width: 70, get: (r) => (r.ai_score != null ? `${r.ai_score}%` : "—") },
        { header: "Last Updated", width: 130, get: (r) => new Date(String(r.updated_at)).toLocaleDateString() },
      ];
      rows = withPosition;
    } else if (type === "recruiters") {
      title = "Recruiter Performance";
      const all = (await listSubmissions(region ? { region } : undefined)).filter((s) => withinRange(s.updated_at, days));
      const stats = new Map<string, { total: number; submitted: number; selected: number; scoreSum: number; scoreCount: number }>();
      const internalOnly = new Set(["New", "Internal Screening", "Ready to Submit"]);
      const offer = new Set(["Offer Extended", "Selected", "Joined"]);
      for (const s of all) {
        const owner = s.recruiter_owner || "Unassigned";
        const e = stats.get(owner) ?? { total: 0, submitted: 0, selected: 0, scoreSum: 0, scoreCount: 0 };
        e.total++;
        if (!internalOnly.has(s.status)) e.submitted++;
        if (offer.has(s.status)) e.selected++;
        if (s.ai_score != null) {
          e.scoreSum += s.ai_score;
          e.scoreCount++;
        }
        stats.set(owner, e);
      }
      columns = [
        { header: "Recruiter", width: 220, get: (r) => String(r.recruiter ?? "") },
        { header: "Total Profiles", width: 150, get: (r) => String(r.total ?? 0) },
        { header: "Submissions", width: 150, get: (r) => String(r.submitted ?? 0) },
        { header: "Selected", width: 150, get: (r) => String(r.selected ?? 0) },
        { header: "Avg Score", width: 150, get: (r) => String(r.avgScore ?? "—") },
      ];
      rows = Array.from(stats.entries()).map(([recruiter, e]) => ({
        recruiter,
        total: e.total,
        submitted: e.submitted,
        selected: e.selected,
        avgScore: e.scoreCount > 0 ? `${Math.round(e.scoreSum / e.scoreCount)}%` : null,
      }));
    } else {
      title = "Position Status & Pipeline Coverage";
      const positions = (await listPositions()).filter((p) => withinRange(p.updated_at, days));
      const submissions = await listSubmissions();
      columns = [
        { header: "Code", width: 90, get: (r) => String(r.position_code ?? "") },
        { header: "Title", width: 180, get: (r) => String(r.position ?? "") },
        { header: "Customer", width: 130, get: (r) => String(r.customer ?? "—") },
        { header: "Region", width: 90, get: (r) => String(r.preferred_region_1 ?? "—") },
        { header: "Status", width: 90, get: (r) => String(r.position_status ?? "") },
        { header: "Openings", width: 80, get: (r) => String(r.openings ?? 0) },
        { header: "Target", width: 70, get: (r) => String(r.target_submissions ?? 0) },
        { header: "Total Subs", width: 80, get: (r) => String(r.totalSubs ?? 0) },
      ];
      rows = positions.map((p) => ({ ...p, totalSubs: submissions.filter((s) => s.position_id === p.id).length }));
    }

    const pdf = await buildReportPdf({
      title,
      subtitle: `${rangeLabel} — generated ${new Date().toLocaleDateString()}`,
      columns,
      rows,
      generatedBy: req.user!.name,
    });

    await recordAudit({ actor: actorFor(req), action: "report_generated", details: `${title} (${rangeLabel})`, ipAddress: req.ip });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${title.replace(/[^a-z0-9]+/gi, "-")}.pdf"`);
    res.send(pdf);
  } catch (error) {
    console.error("[reports] Failed to generate report:", error);
    res.status(500).json({ error: "Couldn't generate that report right now. Please try again." });
  }
});
