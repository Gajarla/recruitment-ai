import type { Match } from "@/lib/api";
import type { Submission } from "@/lib/tracker-api";

export type MatchSource = "resume" | "tracker";

/**
 * A common shape both the AI resume<->JD matcher's Match rows and the Submission
 * Tracker's AI-scored Submissions can be flattened into, so Shortlisted / Rejected /
 * Summary can render one merged, sortable list instead of two parallel systems.
 */
export type MatchLike = {
  id: string;
  source: MatchSource;
  candidateName: string;
  candidateEmail: string | null;
  jobTitle: string;
  score: number;
  aboveThreshold: boolean;
  reasoning: string | null;
  createdAt: string;
  raw: Match | Submission;
};

export function matchToMatchLike(m: Match): MatchLike {
  return {
    id: `resume-${m.id}`,
    source: "resume",
    candidateName: m.candidate?.name || m.candidate?.file_name || "Unknown",
    candidateEmail: m.candidate?.email ?? null,
    jobTitle: m.job?.title ?? "Unknown role",
    score: m.score,
    aboveThreshold: !!m.above_threshold,
    reasoning: m.reasoning,
    createdAt: m.created_at,
    raw: m,
  };
}

/** Only meaningful once a submission has actually been AI-scored against its position — call after filtering on ai_score != null. */
export function submissionToMatchLike(s: Submission): MatchLike {
  return {
    id: `tracker-${s.id}`,
    source: "tracker",
    candidateName: s.candidate_name,
    candidateEmail: s.email,
    jobTitle: s.position?.position ?? "Unassigned position",
    score: s.ai_score ?? 0,
    aboveThreshold: !!s.ai_above_threshold,
    reasoning: s.ai_reasoning,
    createdAt: s.ai_scored_at ?? s.created_at,
    raw: s,
  };
}

export function isScoredSubmission(s: Submission): boolean {
  return s.ai_score != null;
}
