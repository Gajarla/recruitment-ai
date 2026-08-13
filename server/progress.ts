/**
 * In-memory tracker for JD<->candidate pairs that are currently being scored
 * (or just failed). Purely transient — it exists so the UI can show a live
 * "Matching…" status instead of a pair silently having no result yet, which
 * otherwise reads as a wrong/missing outcome. Nothing here is persisted;
 * on restart the pipeline just re-evaluates and repopulates it.
 */

export type PairStatus = "pending" | "error";

export type TrackedPair = {
  candidateId: number;
  jobId: number;
  candidateName: string | null;
  jobTitle: string;
  startedAt: string;
  status: PairStatus;
  error?: string;
};

const pairs = new Map<string, TrackedPair>();

function key(candidateId: number, jobId: number): string {
  return `${candidateId}:${jobId}`;
}

export function markPending(candidateId: number, jobId: number, candidateName: string | null, jobTitle: string) {
  pairs.set(key(candidateId, jobId), {
    candidateId,
    jobId,
    candidateName,
    jobTitle,
    startedAt: new Date().toISOString(),
    status: "pending",
  });
}

export function markError(candidateId: number, jobId: number, message: string) {
  const existing = pairs.get(key(candidateId, jobId));
  pairs.set(key(candidateId, jobId), {
    candidateId,
    jobId,
    candidateName: existing?.candidateName ?? null,
    jobTitle: existing?.jobTitle ?? "",
    startedAt: existing?.startedAt ?? new Date().toISOString(),
    status: "error",
    error: message,
  });
}

export function clearPair(candidateId: number, jobId: number) {
  pairs.delete(key(candidateId, jobId));
}

export function listPairs(): TrackedPair[] {
  return Array.from(pairs.values()).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function pendingCountForCandidate(candidateId: number): number {
  let count = 0;
  for (const p of pairs.values()) if (p.candidateId === candidateId && p.status === "pending") count++;
  return count;
}

export function pendingCountForJob(jobId: number): number {
  let count = 0;
  for (const p of pairs.values()) if (p.jobId === jobId && p.status === "pending") count++;
  return count;
}

export function totalPendingCount(): number {
  let count = 0;
  for (const p of pairs.values()) if (p.status === "pending") count++;
  return count;
}

export function totalErrorCount(): number {
  let count = 0;
  for (const p of pairs.values()) if (p.status === "error") count++;
  return count;
}
