import { request } from "@/lib/api";
import type { UserRole } from "@/lib/auth-api";

export type Position = {
  id: number;
  position_code: string;
  position: string;
  role_type: string | null;
  business_area: string | null;
  preferred_region_1: string | null;
  preferred_region_2: string | null;
  openings: number;
  target_submissions: number;
  priority: string | null;
  position_status: string;
  hiring_manager: string | null;
  notes: string | null;
  job_id: number | null;
  jd_text: string | null;
  jd_file_name: string | null;
  customer: string | null;
  jd_library_id: number | null;
  interview_prompt: string | null;
  created_at: string;
  updated_at: string;
};

export type FollowUpHealth = "Overdue" | "Due Today" | "Due Soon" | "On Track" | "No Date" | "Closed";

export type Submission = {
  id: number;
  submission_code: string;
  submitted_on: string | null;
  candidate_name: string;
  email: string | null;
  phone: string | null;
  position_id: number | null;
  candidate_region: string;
  region_fit: string | null;
  current_location: string | null;
  work_authorization: string | null;
  availability_notice: string | null;
  source_vendor: string | null;
  recruiter_owner: string | null;
  recruiter_user_id: number | null;
  currency: string;
  resource_rate_hr: number | null;
  customer_rate_hr: number | null;
  status: string;
  interview_round: string | null;
  next_action: string | null;
  follow_up_date: string | null;
  comments: string | null;
  resume_link: string | null;
  candidate_id: number | null;
  match_id: number | null;
  resume_text: string | null;
  resume_file_name: string | null;
  has_resume_file: boolean;
  interview_questions: string | null;
  current_employer: string | null;
  total_experience: string | null;
  education: string | null;
  skills: string | null;
  certifications: string | null;
  ai_score: number | null;
  ai_reasoning: string | null;
  ai_above_threshold: 0 | 1;
  ai_scored_at: string | null;
  ai_details: string | null;
  created_at: string;
  updated_at: string;
  margin_hr: number | null;
  margin_pct: number | null;
  follow_up_health: FollowUpHealth;
  position: Position | null;
};

export type SubmissionInput = Partial<{
  submittedOn: string | null;
  candidateName: string;
  email: string | null;
  phone: string | null;
  positionId: number | null;
  candidateRegion: string;
  regionFit: string | null;
  currentLocation: string | null;
  workAuthorization: string | null;
  availabilityNotice: string | null;
  sourceVendor: string | null;
  recruiterOwner: string | null;
  recruiterUserId: number | null;
  currency: string;
  resourceRateHr: number | null;
  customerRateHr: number | null;
  status: string;
  interviewRound: string | null;
  nextAction: string | null;
  followUpDate: string | null;
  comments: string | null;
  resumeLink: string | null;
  candidateId: number | null;
  matchId: number | null;
  resumeText: string | null;
  resumeFileName: string | null;
  resumeFileBase64: string | null;
  resumeFileMime: string | null;
  currentEmployer: string | null;
  totalExperience: string | null;
  education: string | null;
  skills: string | null;
  certifications: string | null;
}>;

export type ListItem = { id: number; category: string; value: string; definition: string | null; sort_order: number };
export type ListsByCategory = Record<string, ListItem[]>;

export type SubmissionPrefill = {
  matchId: number;
  candidateId: number;
  candidateName: string;
  email: string;
  phone: string;
  jobTitle: string | null;
  positionId: number | null;
  defaultRegion: string | null;
};

export type PositionCoverage = {
  positionId: number;
  positionCode: string;
  position: string;
  preferredRegion1: string | null;
  preferredRegion2: string | null;
  openings: number;
  target: number;
  total: number;
  customerPipeline: number;
  interviews: number;
  offerSelected: number;
  joined: number;
  gapToTarget: number;
};

export type RegionBreakdown = { position: string; Nearshore: number; EU: number; US: number; India: number; total: number };

export type RecruiterPerformance = { recruiter: string; totalProfiles: number; submissions: number; selected: number; avgScore: number | null };

export type PositionStatusEntry = {
  positionId: number;
  positionCode: string;
  position: string;
  total: number;
  totals: Record<string, number>;
  regions: Record<string, Record<string, number>>;
};

export type TrackerDashboard = {
  scope: string;
  stats: {
    totalSubmissions: number;
    customerPipeline: number;
    interviews: number;
    overdueFollowUps: number;
    pastScreening: number;
    selectedOrJoined: number;
    joined: number;
    openPositions: number;
    filledPositions: number;
  };
  positionCoverage: PositionCoverage[];
  regionBreakdown: RegionBreakdown[];
  positionStatus: PositionStatusEntry[];
  stageTotals: Record<string, number>;
  stageOrder: string[];
  statusPipeline: Record<string, number>;
  followUpWorkload: Record<string, number>;
  regions: string[];
  recruiterPerformance: RecruiterPerformance[];
};

export type TrackerUser = { id: number; email: string; name: string; role: UserRole };

export type BulkImportResult = { created: number; errors: Array<{ index: number; error: string }> };

export type AuditLogEntry = {
  id: number;
  created_at: string;
  user_id: number | null;
  user_email: string | null;
  user_role: string | null;
  action: string;
  entity_type: string | null;
  entity_id: number | null;
  details: string | null;
  ip_address: string | null;
};

export type RetentionPreview = { submissions: number; positions: number };

export type PositionExtraction = {
  jdText: string;
  jdFileName: string | null;
  suggested: { position: string | null; roleType: string | null; businessArea: string | null; notes: string | null };
};

export type SubmissionExtraction = {
  resumeText: string;
  resumeFileName: string;
  resumeFileBase64: string;
  resumeFileMime: string;
  suggested: {
    candidateName: string | null;
    email: string | null;
    phone: string | null;
    currentLocation: string | null;
    workAuthorization: string | null;
    availabilityNotice: string | null;
    comments: string | null;
    targetPositionTitle: string | null;
    currentEmployer: string | null;
    totalExperience: string | null;
    education: string | null;
    skills: string | null;
    certifications: string | null;
  };
};

export type InterviewQuestions = {
  technical: string[];
  behavioral: string[];
  roleSpecific: string[];
};

export type ScoreBreakdownItem = { score: number; evidence: string };
export type AiScoreDetails = {
  strengths: string[];
  gaps: string[];
  breakdown: {
    mandatorySkills: ScoreBreakdownItem;
    preferredSkills: ScoreBreakdownItem;
    experienceEducation: ScoreBreakdownItem;
    domainExpertise: ScoreBreakdownItem;
  };
  weights: { mandatorySkills: number; preferredSkills: number; experienceEducation: number; domainExpertise: number };
  threshold: number;
};

export type ScoringConfig = {
  id: 1;
  mandatory_skills_weight: number;
  preferred_skills_weight: number;
  experience_education_weight: number;
  domain_expertise_weight: number;
  global_threshold: number;
  updated_at: string;
};

export type Currency = { id: number; code: string; name: string; symbol: string; exchange_rate: number; status: string };

export type AppSettings = {
  id: 1;
  openai_model: string;
  session_timeout_hours: number;
  max_upload_mb: number;
  default_currency: string;
  logo_base64: string | null;
  logo_mime: string | null;
  default_interview_prompt: string | null;
  updated_at: string;
};

export type HrPermissions = {
  id: 1;
  view_rates_margins: number;
  download_resumes: number;
  override_ai_decisions: number;
  create_jds: number;
};

export type JdLibraryEntry = {
  id: number;
  jd_code: string;
  title: string;
  employment_type: string | null;
  version: string;
  threshold: number | null;
  status: string;
  jd_text: string | null;
  role_type: string | null;
  business_area: string | null;
  min_years_experience: number | null;
  position_id: number | null;
  position: Position | null;
  mandatory_skills: string | null;
  preferred_skills: string | null;
  education: string | null;
  interview_questions: string | null;
  created_at: string;
  updated_at: string;
};

export type JdCriteriaExtraction = {
  title: string | null;
  roleType: string | null;
  businessArea: string | null;
  employmentType: string | null;
  minYearsExperience: number | null;
  education: string | null;
  mandatorySkills: string | null;
  preferredSkills: string | null;
};

export type Interview = {
  id: number;
  submission_id: number;
  round: string;
  scheduled_at: string | null;
  interviewers: string | null;
  status: string;
  feedback: string | null;
  created_at: string;
  updated_at: string;
};

export const trackerApi = {
  positions: () => request<Position[]>("/positions"),
  position: (id: number) => request<Position>(`/positions/${id}`),
  positionInterviewPromptDefault: () => request<{ prompt: string }>("/positions/interview-prompt-default"),
  createPosition: (data: Record<string, unknown>) => request<Position>("/positions", { method: "POST", body: JSON.stringify(data) }),
  updatePosition: (id: number, data: Record<string, unknown>) =>
    request<Position>(`/positions/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deletePosition: (id: number) => request<void>(`/positions/${id}`, { method: "DELETE" }),
  extractPositionDoc: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<PositionExtraction>("/positions/extract", { method: "POST", body: form });
  },
  extractPositionText: (text: string) =>
    request<PositionExtraction>("/positions/extract-text", { method: "POST", body: JSON.stringify({ text }) }),

  submissions: () => request<Submission[]>("/submissions"),
  submission: (id: number) => request<Submission>(`/submissions/${id}`),
  createSubmission: (data: SubmissionInput) => request<Submission>("/submissions", { method: "POST", body: JSON.stringify(data) }),
  updateSubmission: (id: number, data: SubmissionInput) =>
    request<Submission>(`/submissions/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteSubmission: (id: number) => request<void>(`/submissions/${id}`, { method: "DELETE" }),
  extractSubmissionDoc: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<SubmissionExtraction>("/submissions/extract", { method: "POST", body: form });
  },
  prefillFromMatch: (matchId: number) => request<SubmissionPrefill>(`/submissions/prefill/from-match/${matchId}`),
  bulkImportSubmissions: (rows: SubmissionInput[]) =>
    request<BulkImportResult>("/submissions/bulk", { method: "POST", body: JSON.stringify({ rows }) }),

  // File downloads go through a plain URL (session cookie rides along automatically) rather than
  // the JSON request() helper, which expects a JSON body back.
  resumeFileUrl: (id: number) => `/api/submissions/${id}/resume-file`,
  brandedResumeUrl: (id: number) => `/api/submissions/${id}/branded-resume`,
  aiScoreReportUrl: (id: number) => `/api/submissions/${id}/ai-score-report`,
  generateInterviewQuestions: (id: number) =>
    request<InterviewQuestions>(`/submissions/${id}/interview-questions`, { method: "POST" }),
  refineInterviewQuestions: (id: number, instruction: string) =>
    request<InterviewQuestions>(`/submissions/${id}/interview-questions/refine`, { method: "POST", body: JSON.stringify({ instruction }) }),
  saveInterviewQuestions: (id: number, questions: InterviewQuestions) =>
    request<InterviewQuestions>(`/submissions/${id}/interview-questions`, { method: "PATCH", body: JSON.stringify(questions) }),

  lists: () => request<ListsByCategory>("/lists"),
  createListItem: (data: { category: string; value: string; definition?: string | null; sortOrder?: number }) =>
    request<ListItem>("/lists", { method: "POST", body: JSON.stringify(data) }),
  updateListItem: (id: number, data: { value?: string; definition?: string | null; sortOrder?: number }) =>
    request<ListItem>(`/lists/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteListItem: (id: number) => request<void>(`/lists/${id}`, { method: "DELETE" }),

  users: () => request<TrackerUser[]>("/users"),
  createUser: (data: { email: string; password: string; name: string; role: UserRole }) =>
    request<TrackerUser>("/users", { method: "POST", body: JSON.stringify(data) }),
  updateUser: (id: number, data: { name?: string; role?: UserRole; password?: string }) =>
    request<TrackerUser>(`/users/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteUser: (id: number) => request<void>(`/users/${id}`, { method: "DELETE" }),

  dashboard: () => request<TrackerDashboard>("/tracker/dashboard"),

  auditLog: () => request<AuditLogEntry[]>("/audit-log"),

  previewPurge: (months: number) => request<RetentionPreview>(`/data-retention/preview?months=${months}`),
  purgeOldRecords: (months: number) =>
    request<RetentionPreview>("/data-retention/purge", { method: "POST", body: JSON.stringify({ months }) }),

  scoringConfig: () => request<ScoringConfig>("/scoring-config"),
  updateScoringConfig: (data: {
    mandatorySkillsWeight: number;
    preferredSkillsWeight: number;
    experienceEducationWeight: number;
    domainExpertiseWeight: number;
    globalThreshold: number;
  }) => request<ScoringConfig>("/scoring-config", { method: "PATCH", body: JSON.stringify(data) }),

  currencies: () => request<Currency[]>("/currencies"),
  createCurrency: (data: { code: string; name: string; symbol: string; exchangeRate?: number }) =>
    request<Currency>("/currencies", { method: "POST", body: JSON.stringify(data) }),
  updateCurrency: (id: number, data: Partial<{ name: string; symbol: string; exchangeRate: number; status: string }>) =>
    request<Currency>(`/currencies/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteCurrency: (id: number) => request<void>(`/currencies/${id}`, { method: "DELETE" }),

  settings: () => request<AppSettings>("/settings"),
  updateSettings: (
    data: Partial<{
      openaiModel: string;
      sessionTimeoutHours: number;
      maxUploadMb: number;
      defaultCurrency: string;
      logoBase64: string | null;
      logoMime: string | null;
      defaultInterviewPrompt: string | null;
    }>
  ) => request<AppSettings>("/settings", { method: "PATCH", body: JSON.stringify(data) }),

  hrPermissions: () => request<HrPermissions>("/hr-permissions"),
  updateHrPermissions: (data: Partial<{ viewRatesMargins: boolean; downloadResumes: boolean; overrideAiDecisions: boolean; createJds: boolean }>) =>
    request<HrPermissions>("/hr-permissions", { method: "PATCH", body: JSON.stringify(data) }),

  jdLibrary: () => request<JdLibraryEntry[]>("/jd-library"),
  jdLibraryEntry: (id: number) => request<JdLibraryEntry>(`/jd-library/${id}`),
  extractJdLibraryDoc: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ jdText: string; suggested: JdCriteriaExtraction }>("/jd-library/extract", { method: "POST", body: form });
  },
  extractJdLibraryText: (text: string) =>
    request<{ jdText: string; suggested: JdCriteriaExtraction }>("/jd-library/extract-text", { method: "POST", body: JSON.stringify({ text }) }),
  createJdLibraryEntry: (data: Record<string, unknown>) => request<JdLibraryEntry>("/jd-library", { method: "POST", body: JSON.stringify(data) }),
  updateJdLibraryEntry: (id: number, data: Record<string, unknown>) =>
    request<JdLibraryEntry>(`/jd-library/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteJdLibraryEntry: (id: number) => request<void>(`/jd-library/${id}`, { method: "DELETE" }),
  generateJdInterviewQuestions: (id: number) =>
    request<InterviewQuestions>(`/jd-library/${id}/interview-questions`, { method: "POST" }),
  refineJdInterviewQuestions: (id: number, instruction: string) =>
    request<InterviewQuestions>(`/jd-library/${id}/interview-questions/refine`, { method: "POST", body: JSON.stringify({ instruction }) }),
  saveJdInterviewQuestions: (id: number, questions: InterviewQuestions) =>
    request<InterviewQuestions>(`/jd-library/${id}/interview-questions`, { method: "PATCH", body: JSON.stringify(questions) }),
  jdLibraryHistory: (id: number) => request<AuditLogEntry[]>(`/jd-library/${id}/history`),
  submissionHistory: (id: number) => request<AuditLogEntry[]>(`/submissions/${id}/history`),
  rescoreSubmission: (id: number) => request<Submission>(`/submissions/${id}/rescore`, { method: "POST" }),
  overrideSubmissionDecision: (id: number, aboveThreshold: boolean) =>
    request<Submission>(`/submissions/${id}/override-decision`, { method: "POST", body: JSON.stringify({ aboveThreshold }) }),

  interviews: () => request<Interview[]>("/interviews"),
  interviewsForSubmission: (submissionId: number) => request<Interview[]>(`/submissions/${submissionId}/interviews`),
  createInterview: (data: { submissionId: number; round: string; scheduledAt?: string | null; interviewers?: string | null; status?: string }) =>
    request<Interview>("/interviews", { method: "POST", body: JSON.stringify(data) }),
  updateInterview: (id: number, data: Partial<{ round: string; scheduledAt: string | null; interviewers: string | null; status: string; feedback: string | null }>) =>
    request<Interview>(`/interviews/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteInterview: (id: number) => request<void>(`/interviews/${id}`, { method: "DELETE" }),

  reportUrl: (type: string, days: string) => `/api/reports/generate?type=${type}&days=${days}`,
};
