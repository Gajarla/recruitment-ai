import fs from "node:fs/promises";
import path from "node:path";
import { CONFIG } from "./config";
import {
  type CandidateRow,
  type JobDescriptionRow,
  type MatchRow,
  deleteCandidate,
  deleteJobDescription,
  deleteUnmatchedSummary,
  getCandidateById,
  getJobDescriptionById,
  getUnmatchedSummary,
  listCandidates,
  listJobDescriptions,
  listMatchesForCandidate,
  listMatchesForJob,
  listNotesForCandidate,
  upsertCandidate,
  upsertJobDescription,
  upsertMatch,
  upsertUnmatchedSummary,
} from "./db";
import { createLimiter, scoreMatch, synthesizeRejectionReason, type ScoringWeights } from "./matcher";
import { extractText, guessEmail, guessName, guessPhone, guessTitle, hashFileAtPath } from "./parser";
import { clearPair, markError, markPending } from "./progress";
import { getScoringConfig } from "./tracker-db";

const limit = createLimiter(CONFIG.MATCH_CONCURRENCY);
const UNMATCHED_FOLDER = "_unmatched";

function sanitizeFolderName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").trim().slice(0, 80) || "untitled";
}

async function copyInto(destDir: string, fileName: string, sourcePath: string) {
  await fs.mkdir(destDir, { recursive: true });
  await fs.copyFile(sourcePath, path.join(destDir, fileName));
}

async function removeIfExists(filePath: string) {
  await fs.rm(filePath, { force: true });
}

function computeFingerprint(rejected: MatchRow[]): string {
  return rejected
    .map((m) => `${m.job_id}:${m.score}`)
    .sort()
    .join("|");
}

/** Scores one JD<->candidate pair and stores the result. Never throws — a failure is recorded via progress.ts. */
async function matchAndRoute(job: JobDescriptionRow, candidate: CandidateRow) {
  try {
    const config = await getScoringConfig();
    const weights: ScoringWeights = {
      mandatorySkills: config.mandatory_skills_weight,
      preferredSkills: config.preferred_skills_weight,
      experienceEducation: config.experience_education_weight,
      domainExpertise: config.domain_expertise_weight,
    };
    const result = await scoreMatch({ title: job.title, content: job.content }, { content: candidate.content }, weights);
    const aboveThreshold = result.score >= config.global_threshold;

    await upsertMatch({
      candidateId: candidate.id,
      jobId: job.id,
      score: result.score,
      reasoning: result.reasoning,
      aboveThreshold,
    });

    clearPair(candidate.id, job.id);
    console.log(
      `[pipeline] ${candidate.name ?? candidate.file_name} x "${job.title}" -> ${result.score}% (${
        aboveThreshold ? "shortlisted" : "rejected"
      })`
    );
  } catch (error) {
    markError(candidate.id, job.id, (error as Error).message);
    console.error(`[pipeline] Failed to score ${candidate.name ?? candidate.file_name} x "${job.title}":`, error);
  }
}

/**
 * Recomputes where a candidate's resume should live on disk from scratch,
 * using the full current set of matches (not just the pair that just
 * changed) so the folders are always self-consistent.
 *
 * - Has >=1 shortlist somewhere: real per-role standing everywhere (a
 *   candidate can be shortlisted for one job and rejected for another
 *   simultaneously) — one copy per job in shortlisted/<job>/ or
 *   rejected/<job>/, matching each match's own status.
 * - Zero shortlists across every job on file: collapse to a single copy in
 *   rejected/_unmatched/ with one synthesized reason, instead of one
 *   rejected/<job>/ copy (and reasoning) per job evaluated.
 */
async function reconcileCandidateRouting(candidate: CandidateRow): Promise<void> {
  const matches = await listMatchesForCandidate(candidate.id); // sorted score DESC
  if (matches.length === 0) return;

  const shortlisted = matches.filter((m) => m.above_threshold);
  const rejected = matches.filter((m) => !m.above_threshold);
  const unmatchedDir = path.join(CONFIG.PATHS.rejected, UNMATCHED_FOLDER);
  const unmatchedFilePath = path.join(unmatchedDir, candidate.file_name);

  if (shortlisted.length > 0) {
    await deleteUnmatchedSummary(candidate.id);
    await removeIfExists(unmatchedFilePath);

    for (const m of matches) {
      const job = await getJobDescriptionById(m.job_id);
      if (!job) continue;
      const jobFolder = sanitizeFolderName(job.title);
      const targetDir = m.above_threshold ? CONFIG.PATHS.shortlisted : CONFIG.PATHS.rejected;
      const staleDir = m.above_threshold ? CONFIG.PATHS.rejected : CONFIG.PATHS.shortlisted;
      await copyInto(path.join(targetDir, jobFolder), candidate.file_name, candidate.file_path);
      await removeIfExists(path.join(staleDir, jobFolder, candidate.file_name));
    }
    return;
  }

  // Fully rejected: no per-job copies, one consolidated profile instead.
  for (const m of rejected) {
    const job = await getJobDescriptionById(m.job_id);
    if (!job) continue;
    const jobFolder = sanitizeFolderName(job.title);
    await removeIfExists(path.join(CONFIG.PATHS.shortlisted, jobFolder, candidate.file_name));
    await removeIfExists(path.join(CONFIG.PATHS.rejected, jobFolder, candidate.file_name));
  }

  const fingerprint = computeFingerprint(rejected);
  const existing = await getUnmatchedSummary(candidate.id);

  let reasoning = existing?.reasoning;
  if (!existing || existing.fingerprint !== fingerprint) {
    try {
      const jobTitles = await Promise.all(rejected.map((m) => getJobDescriptionById(m.job_id)));
      reasoning = await synthesizeRejectionReason(
        candidate.name,
        rejected.map((m, i) => ({
          jobTitle: jobTitles[i]?.title ?? "(deleted job)",
          score: m.score,
          reasoning: m.reasoning ?? "",
        }))
      );
    } catch (error) {
      console.error(
        `[pipeline] Failed to synthesize rejection reason for ${candidate.name ?? candidate.file_name}:`,
        error
      );
      reasoning =
        existing?.reasoning ??
        `Did not meet the ${CONFIG.MATCH_THRESHOLD}% match threshold for any of the ${rejected.length} role(s) evaluated.`;
    }
  }

  await upsertUnmatchedSummary({ candidateId: candidate.id, reasoning: reasoning!, jobCount: rejected.length, fingerprint });
  await copyInto(unmatchedDir, candidate.file_name, candidate.file_path);
}

async function writeCandidateSummary(candidate: CandidateRow) {
  const matches = await listMatchesForCandidate(candidate.id); // already sorted score DESC
  const shortlisted = matches.filter((m) => m.above_threshold);
  const unmatched = matches.length > 0 && shortlisted.length === 0 ? await getUnmatchedSummary(candidate.id) : undefined;

  const notes = (await listNotesForCandidate(candidate.id)).map((n) => ({
    author: n.author,
    note: n.note,
    createdAt: n.created_at,
  }));

  const base = {
    candidateId: candidate.id,
    name: candidate.name,
    email: candidate.email,
    phone: candidate.phone,
    resumeFile: candidate.file_name,
    hrNotes: notes,
    generatedAt: new Date().toISOString(),
  };

  const summary = unmatched
    ? {
        ...base,
        status: "no_match_found" as const,
        jobsEvaluated: unmatched.job_count,
        reasoning: unmatched.reasoning,
        matches: [],
      }
    : {
        ...base,
        status: (matches.length === 0 ? "pending" : "matched") as "pending" | "matched",
        matches: await Promise.all(
          matches.map(async (m) => ({
            jobId: m.job_id,
            jobTitle: (await getJobDescriptionById(m.job_id))?.title ?? "(deleted job)",
            score: m.score,
            status: m.above_threshold ? "shortlisted" : "rejected",
            reasoning: m.reasoning,
          }))
        ),
      };

  await fs.mkdir(CONFIG.PATHS.summary, { recursive: true });
  const safeName = sanitizeFolderName(candidate.name || candidate.file_name);
  const filePath = path.join(CONFIG.PATHS.summary, `${candidate.id}_${safeName}.json`);
  await fs.writeFile(filePath, JSON.stringify(summary, null, 2), "utf-8");
}

/** Rebuilds summary.csv from scratch (from the DB) so it never accumulates duplicate/stale rows. */
async function rewriteSummaryCsv() {
  const candidates = await listCandidates();
  const rows: string[] = ["candidate_id,name,email,phone,job_title,score,status,reasoning"];

  for (const candidate of candidates) {
    const matches = await listMatchesForCandidate(candidate.id);
    const shortlisted = matches.filter((m) => m.above_threshold);

    if (matches.length === 0) {
      rows.push(csvRow([candidate.id, candidate.name, candidate.email, candidate.phone, "", "", "", ""]));
      continue;
    }

    if (shortlisted.length === 0) {
      const unmatched = await getUnmatchedSummary(candidate.id);
      rows.push(
        csvRow([
          candidate.id,
          candidate.name,
          candidate.email,
          candidate.phone,
          "",
          "",
          "no_match_found",
          unmatched?.reasoning ?? "",
        ])
      );
      continue;
    }

    for (const m of matches) {
      const job = await getJobDescriptionById(m.job_id);
      rows.push(
        csvRow([
          candidate.id,
          candidate.name,
          candidate.email,
          candidate.phone,
          job?.title ?? "",
          m.score,
          m.above_threshold ? "shortlisted" : "rejected",
          m.reasoning,
        ])
      );
    }
  }

  await fs.mkdir(CONFIG.PATHS.summary, { recursive: true });
  await fs.writeFile(path.join(CONFIG.PATHS.summary, "summary.csv"), rows.join("\n") + "\n", "utf-8");
}

function csvRow(values: Array<string | number | null>): string {
  return values
    .map((v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(",");
}

/** A new/updated candidate resume: match it against every existing JD. */
export async function handleCandidateFile(filePath: string) {
  try {
    const content = await extractText(filePath);
    if (!content) {
      console.warn(`[pipeline] Skipping empty file: ${filePath}`);
      return;
    }
    const fileHash = await hashFileAtPath(filePath);
    const fileName = path.basename(filePath);

    const { row: candidate, changed } = await upsertCandidate({
      name: guessName(content, fileName),
      email: guessEmail(content),
      phone: guessPhone(content),
      fileName,
      filePath,
      fileHash,
      content,
    });

    if (!changed) {
      console.log(`[pipeline] Candidate unchanged, skipping: ${fileName}`);
      return;
    }

    const jobs = await listJobDescriptions();
    console.log(`[pipeline] Matching candidate "${candidate.name}" against ${jobs.length} job(s)...`);
    jobs.forEach((job) => markPending(candidate.id, job.id, candidate.name, job.title));

    await Promise.all(jobs.map((job) => limit(() => matchAndRoute(job, candidate))));

    await reconcileCandidateRouting(candidate);
    await writeCandidateSummary(candidate);
    await rewriteSummaryCsv();
  } catch (error) {
    console.error(`[pipeline] Failed to process candidate file ${filePath}:`, error);
  }
}

/** A new/updated JD: match it against every existing candidate. */
export async function handleJobFile(filePath: string) {
  try {
    const content = await extractText(filePath);
    if (!content) {
      console.warn(`[pipeline] Skipping empty file: ${filePath}`);
      return;
    }
    const fileHash = await hashFileAtPath(filePath);
    const fileName = path.basename(filePath);

    const { row: job, changed } = await upsertJobDescription({
      title: guessTitle(content, fileName),
      fileName,
      filePath,
      fileHash,
      content,
    });

    if (!changed) {
      console.log(`[pipeline] JD unchanged, skipping: ${fileName}`);
      return;
    }

    const candidates = await listCandidates();
    console.log(`[pipeline] Matching job "${job.title}" against ${candidates.length} candidate(s)...`);
    candidates.forEach((candidate) => markPending(candidate.id, job.id, candidate.name, job.title));

    await Promise.all(
      candidates.map((candidate) =>
        limit(async () => {
          await matchAndRoute(job, candidate);
          await reconcileCandidateRouting(candidate);
          await writeCandidateSummary(candidate);
        })
      )
    );

    await rewriteSummaryCsv();
  } catch (error) {
    console.error(`[pipeline] Failed to process JD file ${filePath}:`, error);
  }
}

export async function refreshCandidateSummaryAndCsv(candidateId: number) {
  const candidate = await getCandidateById(candidateId);
  if (!candidate) return;
  await writeCandidateSummary(candidate);
  await rewriteSummaryCsv();
}

/** Removes a candidate entirely: DB row (matches/notes/unmatched-summary cascade), every file copy, and re-derives the CSV. */
export async function deleteCandidateCompletely(candidateId: number): Promise<boolean> {
  const candidate = await getCandidateById(candidateId);
  if (!candidate) return false;

  const matches = await listMatchesForCandidate(candidateId);
  const jobs = await Promise.all(matches.map((m) => getJobDescriptionById(m.job_id)));
  const jobFolders = jobs.filter((j): j is JobDescriptionRow => Boolean(j)).map((j) => sanitizeFolderName(j.title));

  await deleteCandidate(candidateId);

  await removeIfExists(candidate.file_path);
  for (const folder of jobFolders) {
    await removeIfExists(path.join(CONFIG.PATHS.shortlisted, folder, candidate.file_name));
    await removeIfExists(path.join(CONFIG.PATHS.rejected, folder, candidate.file_name));
  }
  await removeIfExists(path.join(CONFIG.PATHS.rejected, UNMATCHED_FOLDER, candidate.file_name));

  const safeName = sanitizeFolderName(candidate.name || candidate.file_name);
  await removeIfExists(path.join(CONFIG.PATHS.summary, `${candidate.id}_${safeName}.json`));

  await rewriteSummaryCsv();
  return true;
}

/** Removes a JD entirely: DB row (matches cascade), its folders, and reconciles every candidate that had been matched against it. */
export async function deleteJobCompletely(jobId: number): Promise<boolean> {
  const job = await getJobDescriptionById(jobId);
  if (!job) return false;

  const affectedCandidateIds = (await listMatchesForJob(jobId)).map((m) => m.candidate_id);

  await deleteJobDescription(jobId);

  await removeIfExists(job.file_path);
  const jobFolder = sanitizeFolderName(job.title);
  await fs.rm(path.join(CONFIG.PATHS.shortlisted, jobFolder), { recursive: true, force: true });
  await fs.rm(path.join(CONFIG.PATHS.rejected, jobFolder), { recursive: true, force: true });

  for (const candidateId of affectedCandidateIds) {
    const candidate = await getCandidateById(candidateId);
    if (!candidate) continue;
    await reconcileCandidateRouting(candidate);
    await writeCandidateSummary(candidate);
  }
  await rewriteSummaryCsv();
  return true;
}

/**
 * Re-applies routing/consolidation + summary output to every candidate using
 * whatever matches already exist in the DB, without re-scoring anything. Run
 * once at startup so candidates/JDs that were matched under an older version
 * of the routing logic (e.g. before the "one profile" reject consolidation)
 * get reconciled to current behavior even though their source files haven't
 * changed and therefore wouldn't otherwise re-trigger the pipeline.
 */
export async function reconcileAllCandidates(): Promise<void> {
  const candidates = await listCandidates();
  for (const candidate of candidates) {
    await reconcileCandidateRouting(candidate);
    await writeCandidateSummary(candidate);
  }
  await rewriteSummaryCsv();
}
