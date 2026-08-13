export type JobDescription = {
  id: number;
  title: string;
  file_name: string;
  content: string;
  created_at: string;
  matchCount?: number;
  shortlistedCount?: number;
  pendingCount?: number;
};

export type Candidate = {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  file_name: string;
  content: string;
  created_at: string;
  bestScore?: number | null;
  matchCount?: number;
  fullyRejected?: boolean;
  pendingCount?: number;
};

export type Match = {
  id: number;
  candidate_id: number;
  job_id: number;
  score: number;
  reasoning: string | null;
  above_threshold: 0 | 1;
  created_at: string;
  candidate?: Candidate;
  job?: JobDescription;
};

export type Note = {
  id: number;
  candidate_id: number;
  job_id: number | null;
  author: string | null;
  note: string;
  created_at: string;
};

export type UnmatchedSummary = {
  candidate_id: number;
  reasoning: string;
  job_count: number;
  fingerprint: string;
  created_at: string;
  updated_at: string;
  candidate?: Candidate;
};

export type PendingPair = {
  candidateId: number;
  jobId: number;
  candidateName: string | null;
  jobTitle: string;
  startedAt: string;
  status: "pending" | "error";
  error?: string;
};

export type Stats = {
  totalCandidates: number;
  totalJobs: number;
  shortlisted: number;
  rejected: number;
  noMatchFound: number;
  pending: number;
  totalPositions: number;
  totalSubmissions: number;
  shortlistedSubmissions: number;
  rejectedSubmissions: number;
};

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  // 204 No Content (logout, deletes) has no body — res.json() would throw on it.
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  stats: () => request<Stats>("/stats"),
  pending: () => request<PendingPair[]>("/pending"),

  jds: () => request<JobDescription[]>("/jds"),
  jd: (id: number) => request<{ job: JobDescription; matches: Match[]; pendingCount: number }>(`/jds/${id}`),
  uploadJd: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ message: string; fileName: string }>("/jds/upload", { method: "POST", body: form });
  },
  deleteJd: (id: number) => request<void>(`/jds/${id}`, { method: "DELETE" }),

  candidates: () => request<Candidate[]>("/candidates"),
  candidate: (id: number) =>
    request<{
      candidate: Candidate;
      matches: Match[];
      notes: Note[];
      unmatchedSummary: UnmatchedSummary | null;
      pendingCount: number;
    }>(`/candidates/${id}`),
  updateCandidate: (id: number, data: Partial<Pick<Candidate, "name" | "email" | "phone">>) =>
    request<Candidate>(`/candidates/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  uploadCandidate: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ message: string; fileName: string }>("/candidates/upload", { method: "POST", body: form });
  },
  deleteCandidate: (id: number) => request<void>(`/candidates/${id}`, { method: "DELETE" }),

  matches: (params?: { status?: "shortlisted" | "rejected"; jobId?: number; candidateId?: number }) => {
    const search = new URLSearchParams();
    if (params?.status) search.set("status", params.status);
    if (params?.jobId) search.set("jobId", String(params.jobId));
    if (params?.candidateId) search.set("candidateId", String(params.candidateId));
    const qs = search.toString();
    return request<Match[]>(`/matches${qs ? `?${qs}` : ""}`);
  },

  rejected: () => request<{ perJob: Match[]; unmatched: UnmatchedSummary[] }>("/rejected"),

  addNote: (data: { candidateId: number; jobId?: number | null; author?: string; note: string }) =>
    request<Note>("/notes", { method: "POST", body: JSON.stringify(data) }),
  notes: (candidateId: number) => request<Note[]>(`/notes?candidateId=${candidateId}`),
  updateNote: (id: number, note: string) =>
    request<Note>(`/notes/${id}`, { method: "PATCH", body: JSON.stringify({ note }) }),
  deleteNote: (id: number) => request<void>(`/notes/${id}`, { method: "DELETE" }),
};
