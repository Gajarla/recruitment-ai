import OpenAI from "openai";
import { CONFIG } from "./config";

const client = new OpenAI({ apiKey: CONFIG.OPENAI_API_KEY });

export type ScoreBreakdownItem = { score: number; evidence: string };
export type ScoreBreakdown = {
  mandatorySkills: ScoreBreakdownItem;
  preferredSkills: ScoreBreakdownItem;
  experienceEducation: ScoreBreakdownItem;
  domainExpertise: ScoreBreakdownItem;
};

export type MatchResult = {
  score: number; // 0-100
  reasoning: string;
  // Structured scorecard detail (Strengths/Gaps + a per-component breakdown) — the same shape the
  // reference portal's downloadable "AI Score Report" and on-screen Scorecard both show. Optional
  // on the type only because a couple of very old cached rows predate this; every fresh score
  // populates all three.
  strengths: string[];
  gaps: string[];
  breakdown: ScoreBreakdown;
};

/** The model is admin-editable at runtime (Admin -> Settings) instead of only via .env — read
 *  fresh on every call rather than cached, so a change takes effect on the very next request with
 *  no restart. Falls back to the .env default if the settings row can't be read for any reason
 *  (e.g. mid-migration on a very first boot), so this never becomes a hard failure point. */
async function currentModel(): Promise<string> {
  try {
    const { getAppSettings } = await import("./tracker-db");
    const settings = await getAppSettings();
    return settings.openai_model || CONFIG.OPENAI_MODEL;
  } catch {
    return CONFIG.OPENAI_MODEL;
  }
}

/**
 * Generic structured-output call: timeout + retry + JSON guard. Adapted from
 * the safeInvokeLLM pattern used for AI interview evaluation in the original
 * ATS codebase. Both scoreMatch and synthesizeRejectionReason share this.
 */
async function callLLM<T>(
  prompt: string,
  schemaName: string,
  schema: Record<string, unknown>,
  retriesLeft = CONFIG.AI_MAX_RETRIES,
  // Most calls here return one score + a short paragraph — fast. A few (interview question
  // generation, which writes ~12 tailored questions across 3 categories) are heavier and
  // routinely take 60-90s; a caller with that kind of task should pass a longer budget so a
  // merely-slow-but-fine response doesn't get aborted and burn a whole retry cycle for nothing.
  timeoutMs = CONFIG.AI_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await client.chat.completions.create(
      {
        model: await currentModel(),
        messages: [{ role: "user", content: prompt }],
        response_format: {
          type: "json_schema",
          json_schema: { name: schemaName, strict: true, schema },
        },
      },
      { signal: controller.signal }
    );

    const content = response.choices[0]?.message?.content;
    if (!content) throw new Error("Empty response from model");
    return JSON.parse(content) as T;
  } catch (error) {
    if (retriesLeft > 0) {
      console.warn(`[matcher] LLM call failed, retrying (${retriesLeft} left):`, (error as Error).message);
      return callLLM<T>(prompt, schemaName, schema, retriesLeft - 1, timeoutMs);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** A per-criterion breakdown item, shared by both the resume<->JD and Submission<->Position
 *  scoring schemas — same 4 categories the admin-configurable scoring weights use. */
const BREAKDOWN_ITEM_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "number", description: "0-100 score for this component alone" },
    evidence: { type: "string", description: "1-2 sentence explanation citing specific evidence for this component's score" },
  },
  required: ["score", "evidence"],
  additionalProperties: false,
};

const BREAKDOWN_SCHEMA = {
  type: "object",
  properties: {
    mandatorySkills: BREAKDOWN_ITEM_SCHEMA,
    preferredSkills: BREAKDOWN_ITEM_SCHEMA,
    experienceEducation: BREAKDOWN_ITEM_SCHEMA,
    domainExpertise: BREAKDOWN_ITEM_SCHEMA,
  },
  required: ["mandatorySkills", "preferredSkills", "experienceEducation", "domainExpertise"],
  additionalProperties: false,
};

const MATCH_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "number", description: "Match score from 0 to 100" },
    reasoning: {
      type: "string",
      description: "2-4 sentence explanation of the score, referencing specific skills/requirements",
    },
    strengths: {
      type: "array",
      items: { type: "string" },
      description: "3-4 bullet points on what makes this candidate a strong fit — specific, not generic",
    },
    gaps: {
      type: "array",
      items: { type: "string" },
      description: "3-4 bullet points on this candidate's weaknesses or unknowns relative to the role — specific, not generic",
    },
    breakdown: BREAKDOWN_SCHEMA,
  },
  required: ["score", "reasoning", "strengths", "gaps", "breakdown"],
  additionalProperties: false,
};

/** The active AI scoring rubric — admin-editable (Admin -> Scoring Models), read from the DB by
 *  callers and passed in here so this file stays DB-agnostic. Falls back to these same defaults
 *  if a caller doesn't have one yet (e.g. legacy call sites not yet wired to scoring_config). */
export type ScoringWeights = {
  mandatorySkills: number;
  preferredSkills: number;
  experienceEducation: number;
  domainExpertise: number;
};

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  mandatorySkills: 40,
  preferredSkills: 20,
  experienceEducation: 25,
  domainExpertise: 15,
};

function weightGuidance(weights: ScoringWeights): string {
  return `Weight these factors as you form your score:
- Mandatory Skills Match: ${weights.mandatorySkills}%
- Preferred Skills Match: ${weights.preferredSkills}%
- Experience & Education: ${weights.experienceEducation}%
- Domain Expertise: ${weights.domainExpertise}%`;
}

function clampScore(n: unknown): number {
  return Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
}

/** Guards against a malformed/partial breakdown ever reaching the client — clamps every score and
 *  falls back to an empty-evidence placeholder rather than letting `undefined` propagate. */
function normalizeBreakdown(raw: Partial<ScoreBreakdown> | undefined): ScoreBreakdown {
  const item = (i: Partial<ScoreBreakdownItem> | undefined): ScoreBreakdownItem => ({
    score: clampScore(i?.score),
    evidence: i?.evidence?.trim() || "No evidence provided.",
  });
  return {
    mandatorySkills: item(raw?.mandatorySkills),
    preferredSkills: item(raw?.preferredSkills),
    experienceEducation: item(raw?.experienceEducation),
    domainExpertise: item(raw?.domainExpertise),
  };
}

export async function scoreMatch(
  job: { title: string; content: string },
  candidate: { content: string },
  weights: ScoringWeights = DEFAULT_SCORING_WEIGHTS
): Promise<MatchResult> {
  const prompt = `
You are an expert technical recruiter. Compare the candidate's resume against the job description and
score how well the candidate fits the role, on a scale of 0 to 100 (100 = perfect fit).

${weightGuidance(weights)}

Be specific in the reasoning: mention concrete skills/requirements that match or are missing, so an HR
reviewer understands exactly why this score was given.

Job Title: ${job.title}

Job Description:
"""
${job.content.slice(0, 8000)}
"""

Candidate Resume:
"""
${candidate.content.slice(0, 8000)}
"""

Return only the JSON object described by the schema.
`.trim();

  // The schema now asks for strengths/gaps plus a 4-component breakdown with evidence for each —
  // meaningfully more output than the old score+paragraph shape, so it needs the same kind of
  // longer budget as interview-question generation rather than the default (tuned for short calls).
  const parsed = await callLLM<{ score: number; reasoning: string; strengths: string[]; gaps: string[]; breakdown: ScoreBreakdown }>(
    prompt,
    "match_result",
    MATCH_SCHEMA,
    CONFIG.AI_MAX_RETRIES,
    90_000
  );
  return {
    score: clampScore(parsed.score),
    reasoning: parsed.reasoning?.trim() || "No reasoning provided.",
    strengths: parsed.strengths?.filter(Boolean) ?? [],
    gaps: parsed.gaps?.filter(Boolean) ?? [],
    breakdown: normalizeBreakdown(parsed.breakdown),
  };
}

const POSITION_FIT_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "number", description: "Fit score from 0 to 100" },
    reasoning: {
      type: "string",
      description: "2-4 sentence explanation covering role fit, region/location, work authorization, and rate as relevant",
    },
    strengths: {
      type: "array",
      items: { type: "string" },
      description: "3-4 bullet points on what makes this candidate a strong fit — specific, not generic",
    },
    gaps: {
      type: "array",
      items: { type: "string" },
      description: "3-4 bullet points on this candidate's weaknesses or unknowns relative to the role — specific, not generic",
    },
    breakdown: BREAKDOWN_SCHEMA,
  },
  required: ["score", "reasoning", "strengths", "gaps", "breakdown"],
  additionalProperties: false,
};

/**
 * Scores a Submission Tracker candidate against its Position — the manual-entry counterpart to
 * scoreMatch(). Unlike a resume<->JD match, the inputs here are mostly structured tracker fields
 * (region, work authorization, availability, rate) rather than free-form resume text, so the
 * prompt asks the model to weigh those factors explicitly instead of assuming a skills-heavy resume.
 */
export async function scorePositionFit(
  position: { title: string; content: string },
  submission: { content: string },
  weights: ScoringWeights = DEFAULT_SCORING_WEIGHTS
): Promise<MatchResult> {
  const prompt = `
You are an expert technical staffing recruiter. Compare a candidate SUBMISSION against an open POSITION and
score how well the candidate fits, on a scale of 0 to 100 (100 = perfect fit).

${weightGuidance(weights)}

Within those categories, also weigh regional/location fit against the position's preferred regions, work
authorization suitability, availability/notice period, and whether the resource rate is reasonable for the
role. Be specific: call out region, rate, or authorization factors by name when they influence the score,
so an HR reviewer understands exactly why.

POSITION: ${position.title}
${position.content.slice(0, 6000)}

CANDIDATE SUBMISSION:
${submission.content.slice(0, 6000)}

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<{ score: number; reasoning: string; strengths: string[]; gaps: string[]; breakdown: ScoreBreakdown }>(
    prompt,
    "position_fit_result",
    POSITION_FIT_SCHEMA,
    CONFIG.AI_MAX_RETRIES,
    90_000
  );
  return {
    score: clampScore(parsed.score),
    reasoning: parsed.reasoning?.trim() || "No reasoning provided.",
    strengths: parsed.strengths?.filter(Boolean) ?? [],
    gaps: parsed.gaps?.filter(Boolean) ?? [],
    breakdown: normalizeBreakdown(parsed.breakdown),
  };
}

export type ExtractedPositionFields = {
  position: string | null;
  roleType: string | null;
  businessArea: string | null;
  notes: string | null;
};

/** Thrown when the document uploaded as a JD/resume clearly isn't one — a distinct type so route
 * handlers can return a clean 400 instead of a generic extraction-failure message. */
export class ContentMismatchError extends Error {}

const POSITION_EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    isJobDescription: {
      type: "boolean",
      description:
        "True only if this document is genuinely a job description / job posting / role requirements document. False for anything else (a resume, an invoice, a contract, unrelated text, etc).",
    },
    rejectionReason: {
      type: "string",
      description:
        "If isJobDescription is false, a short noun phrase naming what the document actually is (e.g. 'a resume', 'an invoice', 'unrelated text') — NOT a full sentence, it will be inserted into the middle of one. Empty string if isJobDescription is true.",
    },
    position: { type: "string", description: "The job title / position name. Empty string if isJobDescription is false." },
    roleType: { type: "string", description: "A short role category, e.g. 'Program Manager', 'Portfolio Lead'" },
    businessArea: { type: "string", description: "The business unit, domain, or function this role sits in" },
    notes: { type: "string", description: "2-4 sentence summary of the key requirements, responsibilities, or must-haves" },
  },
  required: ["isJobDescription", "rejectionReason", "position", "roleType", "businessArea", "notes"],
  additionalProperties: false,
};

/**
 * Reads an uploaded (or pasted) JD and proposes Position fields for the recruiter to review
 * before saving. Verifies the content is actually a job description in the same call — a
 * candidate resume or unrelated document accidentally attached here is rejected with a clear
 * reason instead of silently producing junk fields.
 */
export async function extractPositionFields(jdText: string): Promise<ExtractedPositionFields> {
  const prompt = `
You are helping a recruiter turn a job description document into a structured Position record.

First, confirm the text below is actually a job description (a role's requirements, responsibilities, and
qualifications) — not a resume, cover letter, or unrelated document. Then, only if it is, extract the fields
described by the schema. If something genuinely isn't stated, use an empty string for that field rather than
guessing.

DOCUMENT:
${jdText.slice(0, 8000)}

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<ExtractedPositionFields & { isJobDescription: boolean; rejectionReason: string }>(
    prompt,
    "position_extraction",
    POSITION_EXTRACTION_SCHEMA
  );

  if (!parsed.isJobDescription) {
    throw new ContentMismatchError(
      `This doesn't look like a job description${parsed.rejectionReason ? ` (looks like: ${parsed.rejectionReason})` : ""}. Please attach or paste an actual job description.`
    );
  }

  return {
    position: parsed.position?.trim() || null,
    roleType: parsed.roleType?.trim() || null,
    businessArea: parsed.businessArea?.trim() || null,
    notes: parsed.notes?.trim() || null,
  };
}

export type ExtractedJdCriteria = {
  title: string | null;
  roleType: string | null;
  businessArea: string | null;
  employmentType: string | null;
  minYearsExperience: number | null;
  education: string | null;
  mandatorySkills: string | null;
  preferredSkills: string | null;
};

const JD_CRITERIA_SCHEMA = {
  type: "object",
  properties: {
    isJobDescription: {
      type: "boolean",
      description:
        "True only if this document is genuinely a job description / job posting / role requirements document. False for anything else (a resume, an invoice, unrelated text, etc).",
    },
    rejectionReason: {
      type: "string",
      description:
        "If isJobDescription is false, a short noun phrase naming what the document actually is — NOT a full sentence. Empty string if isJobDescription is true.",
    },
    title: { type: "string", description: "The job title / position name. Empty string if isJobDescription is false." },
    roleType: { type: "string", description: "A short role category, e.g. 'Program Manager', 'Portfolio Lead'" },
    businessArea: { type: "string", description: "The business unit, domain, or function this role sits in" },
    employmentType: { type: "string", description: "One of: Full-time, Contract-to-hire, Contract, Part-time — best match, or empty string if not stated" },
    minYearsExperience: { type: "integer", description: "Minimum years of experience required, as a whole number. 0 if not stated." },
    education: { type: "string", description: "Required or preferred education level, e.g. 'Bachelor's degree in a related field', or empty string if not stated" },
    mandatorySkills: {
      type: "string",
      description: "Comma-separated list of REQUIRED/must-have skills, tools, and qualifications this role demands — the hard requirements, not nice-to-haves. Empty string if none found.",
    },
    preferredSkills: {
      type: "string",
      description: "Comma-separated list of PREFERRED/nice-to-have skills, tools, or industry experience explicitly called out as a plus rather than required. Empty string if none found.",
    },
  },
  required: [
    "isJobDescription", "rejectionReason", "title", "roleType", "businessArea", "employmentType",
    "minYearsExperience", "education", "mandatorySkills", "preferredSkills",
  ],
  additionalProperties: false,
};

/**
 * Reads an uploaded/pasted JD and proposes JD Library "Key Criteria" fields — the mandatory vs.
 * preferred skill split, education, and experience requirements shown on the JD detail page.
 * Deliberately separate from extractPositionFields: a Position's own quick-attach JD only ever
 * needed a short summary, but a JD Library entry's whole purpose is this structured breakdown.
 */
export async function extractJdCriteria(jdText: string): Promise<ExtractedJdCriteria> {
  const prompt = `
You are helping a recruiter turn a job description document into a structured JD Library record with a
clear split between mandatory and preferred requirements.

First, confirm the text below is actually a job description — not a resume, cover letter, or unrelated
document. Then, only if it is, extract the fields described by the schema. Be decisive about which skills
are truly mandatory (explicitly required) vs. preferred (explicitly optional/a plus) — do not put the same
skill in both lists. If something genuinely isn't stated, use an empty string (or 0 for the year count)
rather than guessing.

DOCUMENT:
${jdText.slice(0, 8000)}

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<ExtractedJdCriteria & { isJobDescription: boolean; rejectionReason: string; minYearsExperience: number }>(
    prompt,
    "jd_criteria_extraction",
    JD_CRITERIA_SCHEMA
  );

  if (!parsed.isJobDescription) {
    throw new ContentMismatchError(
      `This doesn't look like a job description${parsed.rejectionReason ? ` (looks like: ${parsed.rejectionReason})` : ""}. Please attach or paste an actual job description.`
    );
  }

  return {
    title: parsed.title?.trim() || null,
    roleType: parsed.roleType?.trim() || null,
    businessArea: parsed.businessArea?.trim() || null,
    employmentType: parsed.employmentType?.trim() || null,
    minYearsExperience: parsed.minYearsExperience || null,
    education: parsed.education?.trim() || null,
    mandatorySkills: parsed.mandatorySkills?.trim() || null,
    preferredSkills: parsed.preferredSkills?.trim() || null,
  };
}

export type SailotechWorkExperienceSubGroup = { heading: string; bullets: string[] };
export type SailotechWorkExperienceEntry = {
  title: string;
  company: string;
  location: string;
  dates: string;
  bullets: string[];
  // Some roles have a named sub-track of activities worth calling out separately under the same
  // employer (e.g. "Agile Coach Activities" under a PMO role) — rendered as its own bold-italic
  // sub-heading with its own bullets, still nested under that one job entry. Empty array normally.
  subGroups: SailotechWorkExperienceSubGroup[];
};
export type SailotechEducationEntry = { degree: string; institution: string; dates: string; note: string };
export type SailotechCertificationEntry = { name: string; issuer: string; date: string };
export type SailotechLanguageEntry = { language: string; level: string };
export type SailotechResumeFormat = {
  professionalSummary: string;
  // The single "Core Skills" section — both competency phrases (e.g. "Agile Coaching (SAFe,
  // Scrum, Kanban...)") and grouped technical-category lines (e.g. "Programming: Python, Java,
  // C#...") live together here, exactly as Sailotech's own template renders them: one flat list,
  // laid out as a two-column grid.
  coreSkills: string[];
  workExperience: SailotechWorkExperienceEntry[];
  // A separate, narrower flat list of specific tool/platform names for the "Technical Tools &
  // Platforms" section — distinct from coreSkills, some overlap with it is normal and expected.
  technicalTools: string[];
  education: SailotechEducationEntry[];
  activeCertifications: SailotechCertificationEntry[];
  languages: SailotechLanguageEntry[];
};

const SAILOTECH_RESUME_SCHEMA = {
  type: "object",
  properties: {
    professionalSummary: {
      type: "string",
      description: "A 2-4 paragraph professional summary synthesized from the resume, written in a polished third-person-omitted style. Empty string only if truly nothing to summarize.",
    },
    coreSkills: {
      type: "array",
      items: { type: "string" },
      description:
        "10-25 items for the 'Core Skills' section, rendered as a two-column grid — each skill/competency appears EXACTLY ONCE across the whole array, never both as its own short phrase AND folded into a grouped line. Prefer grouped technical-category lines exactly as the source resume groups them (e.g. 'Programming: Python, Java, C#, SQL', 'Databases: SQL Server, MySQL, SAP HANA') where the resume itself groups things that way; use short standalone competency phrases (e.g. 'PMO / Project & Portfolio Management') for everything else. Empty array if none can be inferred.",
    },
    workExperience: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "The job title, in natural title case as it would normally be written (e.g. 'IT PMO Portfolio & Delivery Lead') — even if the source resume has it in inconsistent or all-caps formatting, normalize the casing.",
          },
          company: { type: "string", description: "Employer name" },
          location: { type: "string", description: "Work location(s) as stated (e.g. 'México / USA'), or empty string" },
          dates: { type: "string", description: "Employment period as stated, e.g. 'January 2020 – June 2026'" },
          bullets: { type: "array", items: { type: "string" }, description: "Every accomplishment/responsibility bullet point for this role, not trimmed down — this is a detailed professional resume, not a summary" },
          subGroups: {
            type: "array",
            items: {
              type: "object",
              properties: {
                heading: { type: "string", description: "e.g. 'Agile Coach Activities' — a named sub-track of work under this same employer" },
                bullets: { type: "array", items: { type: "string" } },
              },
              required: ["heading", "bullets"],
              additionalProperties: false,
            },
            description: "Only when the resume itself calls out a distinctly-named sub-set of activities under this role. Empty array otherwise (the normal case).",
          },
        },
        required: ["title", "company", "location", "dates", "bullets", "subGroups"],
        additionalProperties: false,
      },
      description: "Every distinct job/role found in the resume, most recent first. Empty array if no work history is stated.",
    },
    technicalTools: {
      type: "array",
      items: { type: "string" },
      description: "Specific named tools/platforms/products for a separate 'Technical Tools & Platforms' line (e.g. 'Atlassian Suite (JIRA, Confluence)', 'Rational Team Concert 3.0'). Some overlap with coreSkills is fine. Empty array if none stated.",
    },
    education: {
      type: "array",
      items: {
        type: "object",
        properties: {
          degree: { type: "string" },
          institution: { type: "string", description: "Institution name, with its location appended after an em-dash if the resume states one, e.g. 'Tecnológico de Monterrey — México'" },
          dates: { type: "string" },
          note: { type: "string", description: "e.g. grade/GPA, or empty string" },
        },
        required: ["degree", "institution", "dates", "note"],
        additionalProperties: false,
      },
      description: "Formal education/degree entries. Empty array if none stated.",
    },
    activeCertifications: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, issuer: { type: "string" }, date: { type: "string" } },
        required: ["name", "issuer", "date"],
        additionalProperties: false,
      },
      description: "Active professional certifications, most relevant/recent first. Empty array if none stated.",
    },
    languages: {
      type: "array",
      items: {
        type: "object",
        properties: { language: { type: "string" }, level: { type: "string" } },
        required: ["language", "level"],
        additionalProperties: false,
      },
      description: "Spoken/written languages with proficiency level, e.g. level 'Advanced (Cambridge University Certification)'. Empty array if none stated.",
    },
  },
  required: ["professionalSummary", "coreSkills", "workExperience", "technicalTools", "education", "activeCertifications", "languages"],
  additionalProperties: false,
};

/**
 * Reformats a candidate's raw extracted resume text into the fixed Sailotech candidate-resume
 * structure (Professional Summary / Core Skills / Professional Experience / Technical Tools &
 * Platforms / [Active Certifications] / Languages / Education) — every Sailotech Resume export
 * uses this same section layout regardless of how the candidate's own resume was originally
 * organized. Only ever pulls from what's actually in the text; never invents an employer, date,
 * or credential that isn't there.
 */
export async function formatSailotechResume(resumeText: string): Promise<SailotechResumeFormat> {
  const prompt = `
You are reformatting a candidate's resume into Sailotech's standardized candidate-resume template.
Read the resume below and extract its content into the exact sections described by the schema — regardless
of how the original resume is organized (some resumes group everything differently, or not at all). Preserve
detail — this a full professional resume export, not a condensed summary, so keep every bullet point from the
original work experience rather than trimming it down. Only use information genuinely present in the text;
never invent an employer, date range, degree, or certification that isn't actually stated. If a whole section
has nothing to put in it, return an empty array or empty string for that field rather than guessing. Don't
repeat the same skill twice under coreSkills (once as its own line and again folded into a grouped category
line) — pick the one place it belongs. Normalize inconsistent casing (ALL-CAPS or mixed-case titles/headings
in the source) into natural title case throughout.

RESUME TEXT:
${resumeText.slice(0, 16000)}

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<SailotechResumeFormat>(prompt, "sailotech_resume_format", SAILOTECH_RESUME_SCHEMA, CONFIG.AI_MAX_RETRIES, 90_000);
  return {
    professionalSummary: parsed.professionalSummary?.trim() ?? "",
    coreSkills: parsed.coreSkills?.filter(Boolean) ?? [],
    workExperience: (parsed.workExperience ?? []).map((job) => ({ ...job, subGroups: job.subGroups ?? [] })),
    technicalTools: parsed.technicalTools?.filter(Boolean) ?? [],
    education: parsed.education ?? [],
    activeCertifications: parsed.activeCertifications ?? [],
    languages: parsed.languages ?? [],
  };
}

export type ExtractedSubmissionFields = {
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

function buildSubmissionExtractionSchema(allowedWorkAuth: string[]) {
  return {
    type: "object",
    properties: {
      isResume: {
        type: "boolean",
        description:
          "True only if this document is genuinely a resume/CV (a candidate's work history, skills, education). False for anything else (a job description, an invoice, unrelated text, etc).",
      },
      rejectionReason: {
        type: "string",
        description:
          "If isResume is false, a short noun phrase naming what the document actually is (e.g. 'a job description', 'an invoice', 'unrelated text') — NOT a full sentence, it will be inserted into the middle of one. Empty string if isResume is true.",
      },
      candidateName: { type: "string", description: "The candidate's full name. Empty string if isResume is false." },
      email: { type: "string", description: "Email address, or empty string if not present" },
      phone: { type: "string", description: "Phone number, or empty string if not present" },
      currentLocation: { type: "string", description: "City/country the candidate is currently based in, or empty string" },
      workAuthorization: {
        type: "string",
        description: `Best-matching value from this exact list, or empty string if it can't be determined: ${allowedWorkAuth.join(", ")}`,
      },
      availabilityNotice: { type: "string", description: "Notice period or availability if mentioned, or empty string" },
      comments: { type: "string", description: "2-4 sentence summary of the candidate's relevant experience" },
      targetPositionTitle: {
        type: "string",
        description:
          "The specific job title/role this resume is being submitted for, if explicitly stated (e.g. an " +
          "'Applying for' line, a submission header, or a role name in the filename/cover text) — otherwise " +
          "the candidate's current or most recent job title as a best-guess fallback. Empty string only if " +
          "truly indeterminate.",
      },
      currentEmployer: { type: "string", description: "The candidate's current (or most recent) employer/company name, or empty string" },
      totalExperience: {
        type: "string",
        description: "Total years of professional experience as a short phrase (e.g. '8 years', '6+ years'), or empty string if it can't be determined",
      },
      education: {
        type: "string",
        description: "Highest degree(s) and institution(s), as a short one-line summary (e.g. 'B.S. Computer Science, MIT'), or empty string",
      },
      skills: {
        type: "string",
        description: "A comma-separated list of the candidate's key technical/professional skills, most relevant first. Empty string if none found.",
      },
      certifications: {
        type: "string",
        description: "A comma-separated list of professional certifications (e.g. 'PMP, AWS Certified Solutions Architect'), or empty string if none",
      },
    },
    required: [
      "isResume",
      "rejectionReason",
      "candidateName",
      "email",
      "phone",
      "currentLocation",
      "workAuthorization",
      "availabilityNotice",
      "comments",
      "targetPositionTitle",
      "currentEmployer",
      "totalExperience",
      "education",
      "skills",
      "certifications",
    ],
    additionalProperties: false,
  };
}

/**
 * Reads an uploaded resume and proposes Submission fields for the recruiter to review before
 * saving. Verifies the content is actually a resume in the same call — a job description or
 * unrelated document accidentally attached here is rejected with a clear reason instead of
 * silently producing junk fields.
 */
export async function extractSubmissionFields(resumeText: string, allowedWorkAuth: string[]): Promise<ExtractedSubmissionFields> {
  const prompt = `
You are helping a recruiter turn a resume into a structured candidate Submission record.

First, confirm the text below is actually a resume/CV (a candidate's work history, skills, and education) —
not a job description, cover letter, or unrelated document. Then, only if it is, extract the fields described
by the schema. If something genuinely isn't stated, use an empty string for that field rather than guessing.

DOCUMENT:
${resumeText.slice(0, 8000)}

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<ExtractedSubmissionFields & { isResume: boolean; rejectionReason: string }>(
    prompt,
    "submission_extraction",
    buildSubmissionExtractionSchema(allowedWorkAuth)
  );

  if (!parsed.isResume) {
    throw new ContentMismatchError(
      `This doesn't look like a resume${parsed.rejectionReason ? ` (looks like: ${parsed.rejectionReason})` : ""}. Please attach an actual candidate resume.`
    );
  }

  return {
    candidateName: parsed.candidateName?.trim() || null,
    email: parsed.email?.trim() || null,
    phone: parsed.phone?.trim() || null,
    currentLocation: parsed.currentLocation?.trim() || null,
    workAuthorization: allowedWorkAuth.includes(parsed.workAuthorization?.trim() ?? "") ? parsed.workAuthorization!.trim() : null,
    availabilityNotice: parsed.availabilityNotice?.trim() || null,
    comments: parsed.comments?.trim() || null,
    targetPositionTitle: parsed.targetPositionTitle?.trim() || null,
    currentEmployer: parsed.currentEmployer?.trim() || null,
    totalExperience: parsed.totalExperience?.trim() || null,
    education: parsed.education?.trim() || null,
    skills: parsed.skills?.trim() || null,
    certifications: parsed.certifications?.trim() || null,
  };
}

const REJECTION_SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    reasoning: {
      type: "string",
      description: "2-4 sentence consolidated explanation synthesizing the common gaps across all evaluations",
    },
  },
  required: ["reasoning"],
  additionalProperties: false,
};

/**
 * Called when a candidate didn't clear the threshold for ANY job on file.
 * Instead of showing HR one rejection reason per job (which just repeats the
 * same candidate over and over), this collapses every per-job evaluation
 * into a single synthesized explanation of the recurring gap.
 */
export async function synthesizeRejectionReason(
  candidateName: string | null,
  evaluations: Array<{ jobTitle: string; score: number; reasoning: string }>
): Promise<string> {
  const list = evaluations.map((e) => `- ${e.jobTitle} (scored ${e.score}%): ${e.reasoning}`).join("\n");

  const prompt = `
You are an expert technical recruiter. A candidate${
    candidateName ? ` named ${candidateName}` : ""
  } was evaluated against ${evaluations.length} open role(s) and did not meet the fit threshold for any of them.
Here are the per-role evaluations:

${list}

Write ONE consolidated 2-4 sentence explanation, in plain language for an HR reviewer, summarizing the general
pattern of why this candidate isn't a fit for the current openings (e.g. recurring skill or experience gaps).
Do not repeat each role individually — synthesize the common thread across all of them.

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<{ reasoning: string }>(prompt, "rejection_summary", REJECTION_SUMMARY_SCHEMA);
  return parsed.reasoning?.trim() || "Did not meet the match threshold for any of the current openings.";
}

/** Pre-fills a new Position's "Interview Instructions" box — a generic starting point the
 *  recruiter is expected to tailor to that specific role before saving. Every Position stores its
 *  own copy from that point on (positions.interview_prompt), so two positions can diverge freely
 *  even though they both started from this same text. */
export const DEFAULT_POSITION_INTERVIEW_PROMPT = [
  "Focus interview questions on verifying hands-on depth, not just keyword familiarity — ask candidates to walk through specific examples from their own experience rather than define concepts abstractly.",
  "Weight technical questions toward the mandatory skills for this role; use preferred skills for differentiating between otherwise-similar candidates.",
  "Include at least one question that probes how the candidate has handled ambiguity, competing priorities, or a delivery setback, appropriate to this role's seniority.",
  "Avoid generic questions that could apply to any role — every question should reference something specific to this position's actual requirements.",
].join("\n\n");

/**
 * The admin-supplied evaluation rubric for "Enterprise IT PMO Project Portfolio Manager – Clinical
 * Trials Division (CTD)"-style roles — seeded once into app_settings.default_interview_prompt (see
 * seedDefaultInterviewPrompt in tracker-db.ts) so it becomes the pre-filled starting text on every
 * new Position's "Interview Instructions" box from then on. Kept here (not inline in tracker-db.ts)
 * purely so a long prompt constant doesn't clutter the schema-migration file.
 */
export const SEED_DEFAULT_INTERVIEW_PROMPT = `
Evaluate candidates for Enterprise IT PMO Project Portfolio Manager – Clinical Trials Division (CTD) roles. Identify enterprise portfolio leaders, not program or project managers.

ACCEPT
Enterprise Portfolio Manager, IT PMO Portfolio Manager, Portfolio Governance Lead, Technology Portfolio Lead, Strategic Portfolio Manager

REJECT
Program Manager, Project Manager, Delivery Manager, PMO Coordinator, Scrum Master, Technical Lead, Business Analyst

CORE PRINCIPLE
Never assume ownership. Require explicit evidence.
- Managed projects ≠ Portfolio ownership
- Managed programs ≠ Portfolio ownership
- Budget tracking ≠ Financial ownership
- Governance support ≠ Governance leadership
- Executive meetings ≠ Executive influence
If ownership is unclear → FAIL.

EVALUATE EVIDENCE FOR
Portfolio Leadership: portfolio ownership, integrated roadmap, annual planning, quarterly reprioritization, portfolio baseline, demand intake, prioritization, investment governance, portfolio reporting, executive governance, decision support.
Financial Governance: budget ownership, CapEx/OpEx, forecasting, variance management, funding recommendations, business case governance.
Governance: executive steering, stage-gate governance, portfolio reviews, cross-program dependencies, portfolio recovery, risk governance.
Resource Management: capacity planning, resource allocation, vendor governance, SOW governance, vendor performance.
Benefits: KPI ownership, benefits realization, ROI, adoption, value tracking.

CLINICAL TRIAL TECHNOLOGY
Require experience across multiple areas: Clinical Supply Chain, Packaging, Labeling, Distribution, Cold Chain, Logistics, Order-to-Cash, Customer Platforms, Customer Data, Application Modernization, ERP, MES, LIMS, QMS, Data Integration, Workflow Automation, GxP, CSV, Validation.

NON-NEGOTIABLE GATES (PASS/FAIL)
Portfolio ownership, portfolio roadmap, demand management, prioritization, investment governance, financial governance, budget ownership, CapEx/OpEx, capacity planning, vendor governance, executive governance, dependency management, benefits realization, portfolio risk ownership, Clinical Trial technology understanding, regulated/GxP experience.
Any FAIL or unclear ownership = Reject.

STAR PERFORMER SIGNALS (Need ≥5)
Enterprise portfolio ownership, multi-year roadmap, investment decisions, funding recommendations, executive steering, portfolio financial governance, vendor governance, capacity planning, benefits realization, portfolio reprioritization, portfolio recovery, clinical supply-chain transformation, customer platform modernization, application modernization.

QUANTIFIED EVIDENCE
Prefer measurable outcomes: portfolio value, budget managed, forecast accuracy, budget variance, ROI, cost savings, productivity improvements, benefits realized, cycle-time reduction, vendor performance, shipment visibility, billing accuracy, customer adoption.

CATEGORY SCORES (0-100)
Score: Portfolio Leadership, Strategy, Roadmap, Demand Management, Prioritization, Investment Governance, Financial Governance, Vendor Governance, Capacity Planning, Portfolio Governance, Executive Influence, Risk Management, Dependency Management, Benefits Realization, Clinical Trial Technology, Stakeholder Leadership.

OVERALL RATING
85-100 → Must Interview
70-84 → Interview
60-69 → Borderline
<60 → Reject

RULES
No portfolio ownership → Reject. No executive governance → Reject. No financial governance → Max 70. No benefits realization → Max 70. No prioritization → Reject.

RECRUITER CONCERNS
Flag candidates showing only: program delivery, project delivery, PMO reporting, budget tracking, governance administration, vendor coordination, RAID management, status reporting, no investment authority, no prioritization, no capacity planning, weak Clinical Trial technology, weak GxP exposure.

FALSE POSITIVE DETECTION
Challenge claims. If the resume says:
- "Managed portfolio" → What decisions did you personally own?
- "Worked with executives" → What executive decisions changed because of your recommendations?
- "Managed governance" → What authority did you exercise?
- "Managed financials" → Did you approve funding or recommend reallocations?
- "Led transformation" → What prioritization decisions did you personally make?

OUTPUT
Always return: JD Assessment, Role Archetype, PASS/FAIL Gates, Star Performer Signals, Category Scores, Overall Score, Verdict, Strengths, Recruiter Concerns, Capability Gaps, Validation Questions, 15-20 Interview Questions (Easy/Medium/Hard/Scenario), False Positive Analysis, Business Risks, Final Recommendation.
`.trim();

export type InterviewQuestions = {
  technical: string[];
  behavioral: string[];
  roleSpecific: string[];
};

const INTERVIEW_QUESTIONS_SCHEMA = {
  type: "object",
  properties: {
    technical: {
      type: "array",
      items: { type: "string" },
      description: "4-6 technical/skills-verification questions probing specifically the skills and tools this candidate claims, vs. what the role actually requires",
    },
    behavioral: {
      type: "array",
      items: { type: "string" },
      description: "3-5 behavioral/situational questions (leadership, conflict, ambiguity) relevant to the seniority and nature of this specific role",
    },
    roleSpecific: {
      type: "array",
      items: { type: "string" },
      description: "3-5 questions that probe this candidate's specific gaps or unverified claims relative to the role — the things an interviewer should specifically press on",
    },
  },
  required: ["technical", "behavioral", "roleSpecific"],
  additionalProperties: false,
};

/**
 * Generates an interview question set tailored to one specific candidate x position pairing —
 * deliberately NOT a generic question bank: it reads both documents so the "roleSpecific" section
 * can call out this candidate's actual gaps/unverified claims by name, the same way the fit-scoring
 * reasoning does.
 */
export async function generateInterviewQuestions(
  position: { title: string; content: string; instructions?: string | null },
  candidate: { name: string | null; content: string }
): Promise<InterviewQuestions> {
  const prompt = `
You are an expert technical interviewer preparing a hiring manager to interview a specific candidate for a
specific role. Generate targeted interview questions — not generic ones — based on the actual role
requirements and this actual candidate's background.

POSITION: ${position.title}
${position.content.slice(0, 6000)}
${
    position.instructions?.trim()
      ? `\nHIRING TEAM'S INSTRUCTIONS FOR THIS ROLE'S INTERVIEWS (follow these — they take priority over generic defaults):\n${position.instructions.trim().slice(0, 3000)}\n`
      : ""
  }
CANDIDATE${candidate.name ? ` (${candidate.name})` : ""}:
${candidate.content.slice(0, 6000)}

Generate three groups of questions per the schema:
- technical: verify the specific skills/tools this role needs against what this candidate claims
- behavioral: situational/leadership questions fitting this role's seniority and nature
- roleSpecific: questions that press on this particular candidate's gaps or unverified claims relative to
  this particular role — reference specifics from their background, not generic prompts

Return only the JSON object described by the schema.
`.trim();

  // Writing ~12 tailored questions across 3 categories routinely takes 60-90s — well past the
  // default AI_TIMEOUT_MS, which is tuned for the one-score-plus-a-paragraph calls elsewhere in
  // this file. A generous fixed budget here avoids spuriously aborting a response that was simply
  // still in progress, not actually stuck.
  const parsed = await callLLM<InterviewQuestions>(prompt, "interview_questions", INTERVIEW_QUESTIONS_SCHEMA, CONFIG.AI_MAX_RETRIES, 120_000);
  return {
    technical: parsed.technical?.filter(Boolean) ?? [],
    behavioral: parsed.behavioral?.filter(Boolean) ?? [],
    roleSpecific: parsed.roleSpecific?.filter(Boolean) ?? [],
  };
}

/**
 * Applies a recruiter/admin's free-text instruction to an already-generated question set — e.g.
 * "add a question about Kubernetes", "drop the second behavioral question", or a pasted question
 * to fold in. The model is told to keep every existing question that the instruction doesn't touch
 * and only change what was actually asked for, so this reads as an edit, not a fresh regeneration.
 */
export async function refineInterviewQuestions(
  existing: InterviewQuestions,
  instruction: string,
  context?: { positionTitle?: string | null; candidateName?: string | null }
): Promise<InterviewQuestions> {
  const prompt = `
You are helping a recruiter refine an interview question set${context?.positionTitle ? ` for the "${context.positionTitle}" role` : ""}${
    context?.candidateName ? ` (candidate: ${context.candidateName})` : ""
  }.

CURRENT QUESTIONS:
Technical: ${JSON.stringify(existing.technical)}
Behavioral: ${JSON.stringify(existing.behavioral)}
Role-Specific: ${JSON.stringify(existing.roleSpecific)}

THE RECRUITER'S INSTRUCTION:
"""
${instruction.slice(0, 2000)}
"""

Apply this instruction to the question set. Keep every existing question that the instruction doesn't ask you
to change, add, or remove — this is an edit, not a fresh rewrite. If the instruction pastes in ready-made
question(s), fold them into the most appropriate category as-is (lightly cleaned up for phrasing only). If the
instruction asks to remove or replace a question, do so. Return the FULL updated set of all three categories
per the schema (not just what changed).

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<InterviewQuestions>(prompt, "interview_questions", INTERVIEW_QUESTIONS_SCHEMA, CONFIG.AI_MAX_RETRIES, 90_000);
  return {
    technical: parsed.technical?.filter(Boolean) ?? [],
    behavioral: parsed.behavioral?.filter(Boolean) ?? [],
    roleSpecific: parsed.roleSpecific?.filter(Boolean) ?? [],
  };
}

/**
 * Generates a generic interview question bank for a JD Library entry — for the role in general,
 * not any one candidate (that's generateInterviewQuestions above, used from a Submission). Reused
 * by recruiters prepping any interview for this role.
 */
export async function generateJdInterviewQuestions(jd: { title: string; content: string }): Promise<InterviewQuestions> {
  const prompt = `
You are an expert technical interviewer building a standard interview question bank for a role, to be reused
across every candidate interviewed for it — not tailored to any specific person.

ROLE: ${jd.title}
${jd.content.slice(0, 8000)}

Generate three groups of questions per the schema:
- technical: verify the specific skills/tools this role's mandatory and preferred requirements call for
- behavioral: situational/leadership questions fitting this role's seniority and nature
- roleSpecific: questions that probe the trickiest or most differentiating requirements of this specific
  role — the things that separate a strong candidate from a merely adequate one

Return only the JSON object described by the schema.
`.trim();

  const parsed = await callLLM<InterviewQuestions>(prompt, "jd_interview_questions", INTERVIEW_QUESTIONS_SCHEMA, CONFIG.AI_MAX_RETRIES, 120_000);
  return {
    technical: parsed.technical?.filter(Boolean) ?? [],
    behavioral: parsed.behavioral?.filter(Boolean) ?? [],
    roleSpecific: parsed.roleSpecific?.filter(Boolean) ?? [],
  };
}

/** Simple concurrency limiter so we don't fire off unbounded parallel OpenAI calls. */
export function createLimiter(maxConcurrent: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    if (active >= maxConcurrent || queue.length === 0) return;
    active++;
    const run = queue.shift()!;
    run();
  };

  return function limit<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      queue.push(() => {
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
  };
}
