import { CONFIG } from "./config";
import { getCandidateById, getJobDescriptionById } from "./db";
import { createLimiter, scorePositionFit, type ScoringWeights } from "./matcher";
import {
  clearSubmissionScore,
  getPositionById,
  getScoringConfig,
  getSubmissionById,
  listSubmissions,
  resolveLinkedJdForPosition,
  updateSubmissionScore,
  type PositionRow,
  type SubmissionRow,
} from "./tracker-db";

const limit = createLimiter(CONFIG.MATCH_CONCURRENCY);

async function buildPositionText(position: PositionRow): Promise<string> {
  const lines = [
    `Role Type: ${position.role_type ?? "n/a"}`,
    `Business Area: ${position.business_area ?? "n/a"}`,
    `Preferred Regions: ${[position.preferred_region_1, position.preferred_region_2].filter(Boolean).join(", ") || "any"}`,
    `Priority: ${position.priority ?? "n/a"}`,
  ];
  if (position.notes) lines.push(`Notes: ${position.notes}`);

  // JD content can come from three places, all pulled in when present rather than just the first
  // one found — a position set up via the JD Library (mandatory/preferred skills as their own
  // structured fields) needs those actually reaching the scorer, not just whichever free-text
  // field happened to be filled in first: the linked JD Library entry (either link direction),
  // this Position's own quick-attach jd_text, and — for positions set up the original way — a
  // linked file-watched Job Description.
  const linkedJd = await resolveLinkedJdForPosition(position);
  if (linkedJd) {
    if (linkedJd.mandatory_skills) lines.push(`Mandatory Skills: ${linkedJd.mandatory_skills}`);
    if (linkedJd.preferred_skills) lines.push(`Preferred Skills: ${linkedJd.preferred_skills}`);
    if (linkedJd.education) lines.push(`Education Requirement: ${linkedJd.education}`);
    if (linkedJd.jd_text) lines.push(`\nFull Job Description (from JD Library "${linkedJd.title}"):\n${linkedJd.jd_text}`);
  }
  if (position.jd_text) {
    lines.push(`\nFull Job Description:\n${position.jd_text}`);
  } else if (position.job_id) {
    const job = await getJobDescriptionById(position.job_id);
    if (job) lines.push(`\nFull Job Description:\n${job.content}`);
  }
  return lines.join("\n");
}

async function buildSubmissionText(submission: SubmissionRow): Promise<string> {
  const lines = [
    `Candidate Region: ${submission.candidate_region}`,
    submission.region_fit ? `Region Fit Assessment: ${submission.region_fit}` : null,
    submission.current_location ? `Current Location: ${submission.current_location}` : null,
    submission.work_authorization ? `Work Authorization: ${submission.work_authorization}` : null,
    submission.availability_notice ? `Availability / Notice: ${submission.availability_notice}` : null,
    submission.resource_rate_hr != null ? `Resource Rate: ${submission.resource_rate_hr} ${submission.currency}/hr` : null,
    submission.customer_rate_hr != null ? `Customer Rate: ${submission.customer_rate_hr} ${submission.currency}/hr` : null,
    submission.comments ? `Comments: ${submission.comments}` : null,
  ].filter((l): l is string => Boolean(l));

  // Prefer the resume text captured directly on this Submission (via the "Upload Resume" extraction
  // flow); fall back to a linked file-watched Candidate for submissions promoted from an AI match.
  if (submission.resume_text) {
    lines.push(`\nResume:\n${submission.resume_text}`);
  } else if (submission.candidate_id) {
    const candidate = await getCandidateById(submission.candidate_id);
    if (candidate) lines.push(`\nResume:\n${candidate.content}`);
  }
  return lines.join("\n");
}

/** Scores (or re-scores) one submission against its linked position. No-op / clears score if unlinked. */
export async function scoreSubmissionAgainstPosition(submissionId: number): Promise<void> {
  const submission = await getSubmissionById(submissionId);
  if (!submission) return;
  if (!submission.position_id) {
    await clearSubmissionScore(submissionId);
    return;
  }
  const position = await getPositionById(submission.position_id);
  if (!position) {
    await clearSubmissionScore(submissionId);
    return;
  }

  try {
    const [positionText, submissionText, config] = await Promise.all([
      buildPositionText(position),
      buildSubmissionText(submission),
      getScoringConfig(),
    ]);
    const weights: ScoringWeights = {
      mandatorySkills: config.mandatory_skills_weight,
      preferredSkills: config.preferred_skills_weight,
      experienceEducation: config.experience_education_weight,
      domainExpertise: config.domain_expertise_weight,
    };
    const result = await scorePositionFit({ title: position.position, content: positionText }, { content: submissionText }, weights);
    const aboveThreshold = result.score >= config.global_threshold;
    await updateSubmissionScore(submissionId, {
      score: result.score,
      reasoning: result.reasoning,
      aboveThreshold,
      details: JSON.stringify({ strengths: result.strengths, gaps: result.gaps, breakdown: result.breakdown, weights, threshold: config.global_threshold }),
    });
    console.log(
      `[tracker-matching] ${submission.candidate_name} x "${position.position}" -> ${result.score}% (${
        aboveThreshold ? "shortlisted" : "rejected"
      })`
    );
  } catch (error) {
    console.error(`[tracker-matching] Failed to score submission ${submissionId}:`, error);
  }
}

/** Re-scores every submission linked to a position — used when the position's own details change. */
export async function rescoreSubmissionsForPosition(positionId: number): Promise<void> {
  const submissions = (await listSubmissions()).filter((s) => s.position_id === positionId);
  await Promise.all(submissions.map((s) => limit(() => scoreSubmissionAgainstPosition(s.id))));
}
