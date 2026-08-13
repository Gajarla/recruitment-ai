import bcrypt from "bcryptjs";
import { db } from "./db";
import { decryptField, encryptField, hashForLookup } from "./crypto";
import { DEFAULT_LOGO_BASE64, DEFAULT_LOGO_MIME } from "./assets/logoData";
import { SEED_DEFAULT_INTERVIEW_PROMPT } from "./matcher";

// ---------------------------------------------------------------------------
// Schema — mirrors the Sailotech "Recruitment Submission Tracker" workbook:
// Dashboard / Position Setup / Submissions / Lists sheets become tables here.
// Kept in a separate module from db.ts because it's a distinct domain (the
// manual customer-submission pipeline) that links to, but doesn't replace,
// the AI JD<->resume matching tables in db.ts.
// ---------------------------------------------------------------------------

/** Idempotent "add column if missing" — lets an already-existing submissions table pick up new
 *  AI-fit columns on boot. SQLite has no `ADD COLUMN IF NOT EXISTS`, so the idempotency check has
 *  to happen on this side: look the column up in the table's own PRAGMA info first, only run the
 *  ALTER if it's genuinely missing. */
async function ensureColumn(table: string, column: string, ddl: string): Promise<void> {
  const columns = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  if (columns.some((c) => c.name === column)) return;
  await db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

/**
 * Creates every tracker table if it doesn't exist yet, and brings an older database file up to
 * date (every AI-fit/document column added after the original launch) via `ensureColumn`'s own
 * PRAGMA-based idempotency check. This file is always fresh for this particular copy of the app,
 * but the migration logic is still written to be safe to run against an existing one, same as
 * every other environment this codebase has run in.
 */
export async function initTrackerSchema(): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CONSTRAINT users_role_check CHECK (role IN ('admin','hr','recruiter_eu','recruiter_usa','recruiter_ind')),
      created_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    CREATE TABLE IF NOT EXISTS positions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      position_code TEXT NOT NULL UNIQUE,
      position TEXT NOT NULL,
      role_type TEXT,
      business_area TEXT,
      preferred_region_1 TEXT,
      preferred_region_2 TEXT,
      openings INTEGER NOT NULL DEFAULT 1,
      target_submissions INTEGER NOT NULL DEFAULT 5,
      priority TEXT,
      position_status TEXT NOT NULL DEFAULT 'Open',
      hiring_manager TEXT,
      notes TEXT,
      job_id INTEGER REFERENCES job_descriptions(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_code TEXT NOT NULL UNIQUE,
      submitted_on TEXT,
      candidate_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL,
      candidate_region TEXT NOT NULL,
      region_fit TEXT,
      current_location TEXT,
      work_authorization TEXT,
      availability_notice TEXT,
      source_vendor TEXT,
      recruiter_owner TEXT,
      recruiter_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      resource_rate_hr REAL,
      customer_rate_hr REAL,
      status TEXT NOT NULL DEFAULT 'New',
      interview_round TEXT,
      next_action TEXT,
      follow_up_date TEXT,
      comments TEXT,
      resume_link TEXT,
      candidate_id INTEGER REFERENCES candidates(id) ON DELETE SET NULL,
      match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    CREATE TABLE IF NOT EXISTS lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      value TEXT NOT NULL,
      definition TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(category, value)
    );

    -- Who did what, when — every create/update/delete on Positions, Submissions, Users, and Lists,
    -- plus every login attempt. user_id is nullable (a failed login before authentication has no
    -- user yet) and intentionally has no FK/CASCADE — a log entry must survive the account it
    -- describes being deleted later.
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      user_id INTEGER,
      user_email TEXT,
      user_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      details TEXT,
      ip_address TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_submissions_position ON submissions(position_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_region ON submissions(candidate_region);
    CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status);
    CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);
  `);

  // (No separate "upgrade an old users table's role CHECK" step here — this is a fresh SQLite
  // file every time, so the CREATE TABLE above already has the full role list from the start.
  // SQLite also has no ALTER-a-constraint-in-place mechanism the way Postgres does, so this only
  // ever mattered for an existing deployment being upgraded, not a from-scratch database.)

  // AI fit score between a submission and its linked position — computed the same way as the
  // resume<->JD matcher, but from the submission's structured fields (region, rate, work
  // authorization, availability) plus the linked resume/JD text when available.
  await ensureColumn("submissions", "ai_score", "ai_score REAL");
  await ensureColumn("submissions", "ai_reasoning", "ai_reasoning TEXT");
  await ensureColumn("submissions", "ai_above_threshold", "ai_above_threshold INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("submissions", "ai_scored_at", "ai_scored_at TEXT");
  // Structured scorecard detail (Strengths/Gaps + a per-component breakdown) as a JSON blob — kept
  // separate from ai_reasoning (the short paragraph) since it's a richer, structured shape the
  // Scorecard UI and the downloadable AI Score Report both render directly.
  await ensureColumn("submissions", "ai_details", "ai_details TEXT");

  // Full extracted resume/JD text, captured directly on the row when a document is uploaded through
  // the "New Position" / "New Submission" flows — the AI fit scorer reads these first, so a manually
  // entered Position/Submission with an attached document is judged on more than just its structured
  // fields, without needing the separate file-watched job_descriptions/candidates tables.
  await ensureColumn("submissions", "resume_text", "resume_text TEXT");
  await ensureColumn("submissions", "resume_file_name", "resume_file_name TEXT");
  await ensureColumn("positions", "jd_text", "jd_text TEXT");
  await ensureColumn("positions", "jd_file_name", "jd_file_name TEXT");

  // The original uploaded resume file itself (base64-encoded), so it can be downloaded again later —
  // previously only the extracted text was kept. Encrypted at rest the same way resume_text is.
  await ensureColumn("submissions", "resume_file_base64", "resume_file_base64 TEXT");
  await ensureColumn("submissions", "resume_file_mime", "resume_file_mime TEXT");
  // Cached AI-generated interview questions for this candidate x position — generated on demand,
  // cached here so re-opening the detail page doesn't re-spend an OpenAI call every time.
  await ensureColumn("submissions", "interview_questions", "interview_questions TEXT");

  // Cached AI-reformatted Sailotech Resume structure (the same JSON shape buildSailotechResumePdf
  // renders) plus a hash of whatever it was built from — downloading the same candidate's resume
  // twice used to re-run the full ~15-30s AI reformatting call every single time. Now it's only
  // recomputed when the source (resume_text, or the structured fallback fields) actually changed.
  await ensureColumn("submissions", "sailotech_resume_format", "sailotech_resume_format TEXT");
  await ensureColumn("submissions", "sailotech_resume_format_hash", "sailotech_resume_format_hash TEXT");

  // The end client this requisition is being staffed for — separate from "Hiring Manager" (an
  // individual) and from the internal "Business Area".
  await ensureColumn("positions", "customer", "customer TEXT");

  // A per-position "Interview Instructions" prompt — the client pre-fills this with a generalized
  // default when a new Position is created (see DEFAULT_POSITION_INTERVIEW_PROMPT in matcher.ts),
  // the recruiter edits/saves it for that specific role, and it's fed into every AI-generated
  // interview question set for candidates submitted against this position from then on.
  await ensureColumn("positions", "interview_prompt", "interview_prompt TEXT");

  // ---- v2 additions below: configurable scoring, currencies with FX rates, app-wide settings,
  // HR permission toggles, a standalone JD library, and structured Interview records. ----

  await db.exec(`
    -- Singleton (always id=1) — the active AI scoring rubric. Editable by Admin; scoreMatch/
    -- scorePositionFit read it at call time instead of using a hardcoded weighting.
    CREATE TABLE IF NOT EXISTS scoring_config (
      id INTEGER PRIMARY KEY DEFAULT 1,
      mandatory_skills_weight INTEGER NOT NULL DEFAULT 40,
      preferred_skills_weight INTEGER NOT NULL DEFAULT 20,
      experience_education_weight INTEGER NOT NULL DEFAULT 25,
      domain_expertise_weight INTEGER NOT NULL DEFAULT 15,
      global_threshold INTEGER NOT NULL DEFAULT 75,
      updated_at TEXT NOT NULL DEFAULT (now_utc_text()),
      CONSTRAINT single_row CHECK (id = 1)
    );

    CREATE TABLE IF NOT EXISTS currencies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      exchange_rate REAL NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Active'
    );

    -- Singleton (always id=1) — platform-wide configuration previously hardcoded in .env/config.ts.
    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      openai_model TEXT NOT NULL DEFAULT 'gpt-5',
      session_timeout_hours INTEGER NOT NULL DEFAULT 168,
      max_upload_mb INTEGER NOT NULL DEFAULT 1,
      default_currency TEXT NOT NULL DEFAULT 'USD',
      updated_at TEXT NOT NULL DEFAULT (now_utc_text()),
      CONSTRAINT single_row CHECK (id = 1)
    );

    -- Singleton (always id=1) — what the HR role is allowed to do, admin-configurable at runtime
    -- instead of only via the static Role Access reference page.
    CREATE TABLE IF NOT EXISTS hr_permissions (
      id INTEGER PRIMARY KEY DEFAULT 1,
      view_rates_margins INTEGER NOT NULL DEFAULT 1,
      download_resumes INTEGER NOT NULL DEFAULT 1,
      override_ai_decisions INTEGER NOT NULL DEFAULT 1,
      create_jds INTEGER NOT NULL DEFAULT 1,
      CONSTRAINT single_row CHECK (id = 1)
    );

    -- A reusable, versioned Job Description — separate from positions.jd_text (which stays as a
    -- position's own "quick attach" JD for backward compatibility). A library JD can be linked
    -- from multiple Positions and carries its own match threshold.
    CREATE TABLE IF NOT EXISTS jd_library (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jd_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      employment_type TEXT,
      version TEXT NOT NULL DEFAULT 'v1',
      threshold INTEGER,
      status TEXT NOT NULL DEFAULT 'Draft',
      jd_text TEXT,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );

    -- A scheduled interview — replaces the old single interview_round text field with a real,
    -- listable record (round/type, schedule, interviewer(s), status). submissions.interview_round
    -- stays as-is for backward compatibility / quick display; this table is the source of truth
    -- for the Interviews screen.
    CREATE TABLE IF NOT EXISTS interviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      round TEXT NOT NULL,
      scheduled_at TEXT,
      interviewers TEXT,
      status TEXT NOT NULL DEFAULT 'Scheduled',
      feedback TEXT,
      created_at TEXT NOT NULL DEFAULT (now_utc_text()),
      updated_at TEXT NOT NULL DEFAULT (now_utc_text())
    );
    CREATE INDEX IF NOT EXISTS idx_interviews_submission ON interviews(submission_id);
  `);

  await ensureColumn("positions", "jd_library_id", "jd_library_id INTEGER REFERENCES jd_library(id) ON DELETE SET NULL");

  // Richer JD Library fields (role type, business area, minimum experience, and the Position this
  // draft was created for) — added after the initial jd_library table so existing deployments pick
  // them up via ALTER rather than needing a fresh table.
  await ensureColumn("jd_library", "role_type", "role_type TEXT");
  await ensureColumn("jd_library", "business_area", "business_area TEXT");
  await ensureColumn("jd_library", "min_years_experience", "min_years_experience INTEGER");
  await ensureColumn("jd_library", "position_id", "position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL");
  // Structured "Key Criteria" (mandatory/preferred skills, education) — AI-extracted from the JD
  // text alongside the existing role/business-area/experience fields, and a cached AI-generated
  // interview question set for this role in general (not tied to any one candidate).
  await ensureColumn("jd_library", "mandatory_skills", "mandatory_skills TEXT");
  await ensureColumn("jd_library", "preferred_skills", "preferred_skills TEXT");
  await ensureColumn("jd_library", "education", "education TEXT");
  await ensureColumn("jd_library", "interview_questions", "interview_questions TEXT");

  const scoringCount = (await db.prepare("SELECT COUNT(*) AS c FROM scoring_config").get<{ c: number }>())!.c;
  if (scoringCount === 0) await db.exec("INSERT INTO scoring_config (id) VALUES (1)");

  const settingsCount = (await db.prepare("SELECT COUNT(*) AS c FROM app_settings").get<{ c: number }>())!.c;
  if (settingsCount === 0) await db.exec("INSERT INTO app_settings (id) VALUES (1)");

  // The Sailotech logo used in server-generated documents (currently the Sailotech Resume export)
  // — stored as base64 in the DB, not read from a file on every request, so it survives a fresh
  // deploy/restore and can be swapped by an admin later without a code change. Backfilled once from
  // the bundled default asset below if nothing's been stored yet.
  await ensureColumn("app_settings", "logo_base64", "logo_base64 TEXT");
  await ensureColumn("app_settings", "logo_mime", "logo_mime TEXT");
  await seedDefaultLogo();

  // The starting text every new Position's "Interview Instructions" box is pre-filled with —
  // admin-editable (Settings), stored in the DB rather than hardcoded so it can be swapped without
  // a code change. Backfilled once from SEED_DEFAULT_INTERVIEW_PROMPT if nothing's been stored yet.
  await ensureColumn("app_settings", "default_interview_prompt", "default_interview_prompt TEXT");
  await seedDefaultInterviewPrompt();

  const permissionsCount = (await db.prepare("SELECT COUNT(*) AS c FROM hr_permissions").get<{ c: number }>())!.c;
  if (permissionsCount === 0) await db.exec("INSERT INTO hr_permissions (id) VALUES (1)");

  const currencyCount = (await db.prepare("SELECT COUNT(*) AS c FROM currencies").get<{ c: number }>())!.c;
  if (currencyCount === 0) {
    const defaults: Array<{ code: string; name: string; symbol: string; rate: number }> = [
      { code: "USD", name: "US Dollar", symbol: "$", rate: 1 },
      { code: "EUR", name: "Euro", symbol: "€", rate: 0.92 },
      { code: "GBP", name: "British Pound", symbol: "£", rate: 0.79 },
      { code: "INR", name: "Indian Rupee", symbol: "₹", rate: 83.2 },
      { code: "MXN", name: "Mexican Peso", symbol: "MX$", rate: 18.5 },
      { code: "CAD", name: "Canadian Dollar", symbol: "CA$", rate: 1.36 },
    ];
    for (const c of defaults) {
      await db
        .prepare("INSERT INTO currencies (code, name, symbol, exchange_rate) VALUES (@code, @name, @symbol, @rate)")
        .run(c);
    }
  }

  // Richer candidate profile fields — populated either by the resume auto-extraction (matcher.ts'
  // extractSubmissionFields) or entered by hand. skills is stored as a single comma-separated string
  // (simple tags, no separate join table) rather than JSON, to keep it trivially editable as a
  // plain-text input on the form.
  await ensureColumn("submissions", "current_employer", "current_employer TEXT");
  await ensureColumn("submissions", "total_experience", "total_experience TEXT");
  await ensureColumn("submissions", "education", "education TEXT");
  await ensureColumn("submissions", "skills", "skills TEXT");
  await ensureColumn("submissions", "certifications", "certifications TEXT");

  await migrateUserEmailEncryption();
}

/**
 * Brings user login emails up to the same field-level encryption standard as every other kind of
 * PII in this app (resumes, phone numbers, JD text). Passwords were already one-way bcrypt
 * hashes — that part needed no change. Email is different: it has to stay both encrypted at rest
 * AND exact-match lookupable for login, which plain `encryptField()` can't do (a random IV means
 * the same email encrypts differently every time). So this adds a second column, `email_lookup`
 * — a deterministic HMAC "blind index" (see hashForLookup in crypto.ts) — and moves the unique
 * constraint onto it, since encrypted `email` values never usefully collide.
 *
 * Runs on every boot, like every other `ensureColumn` migration in this file. It's a no-op after
 * the first run: only rows where `email_lookup IS NULL` (not yet migrated) get touched, so a
 * freshly-registered user created after this shipped is skipped here and handled by
 * createUser/updateUser writing both columns directly.
 */
async function migrateUserEmailEncryption(): Promise<void> {
  await ensureColumn("users", "email_lookup", "email_lookup TEXT");

  const legacyRows = await db
    .prepare("SELECT id, email FROM users WHERE email_lookup IS NULL")
    .all<{ id: number; email: string }>();
  for (const row of legacyRows) {
    // These rows predate encryption entirely, so `row.email` here is always plaintext — never
    // double-encrypted, since this WHERE clause only ever matches not-yet-migrated rows.
    await db
      .prepare("UPDATE users SET email = ?, email_lookup = ? WHERE id = ?")
      .run(encryptField(row.email), hashForLookup(row.email), row.id);
  }
  if (legacyRows.length > 0) {
    console.log(`[startup] Encrypted ${legacyRows.length} existing user email(s) at rest.`);
  }

  // (No "drop the old UNIQUE on email" step here — SQLite can't alter a constraint in place at
  // all, and this is a fresh file every time anyway, so the users table below is never created
  // with that UNIQUE in the first place; email_lookup's own unique index is the only uniqueness
  // guarantee, from the start.)
  await db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_email_lookup_key ON users(email_lookup)`);
}

/**
 * One-time backfill: if app_settings.logo_base64 has never been set (fresh DB, or an existing
 * deployment upgrading from before this column existed), seed it from the bundled default Sailotech
 * icon so the Sailotech Resume PDF has a real logo out of the box, with no manual admin step. Only
 * ever writes when the column is still NULL, so it never clobbers a logo an admin later uploaded.
 * Runs on every boot, like every other migration in this file.
 */
async function seedDefaultLogo(): Promise<void> {
  const row = await db.prepare("SELECT logo_base64 FROM app_settings WHERE id = 1").get<{ logo_base64: string | null }>();
  if (row?.logo_base64) return;
  await db.prepare("UPDATE app_settings SET logo_base64 = ?, logo_mime = ? WHERE id = 1").run(DEFAULT_LOGO_BASE64, DEFAULT_LOGO_MIME);
  console.log("[startup] Seeded default Sailotech logo into app_settings.");
}

/** Same one-time backfill pattern as seedDefaultLogo, for the default "Interview Instructions"
 *  starting text. Only ever writes when the column is still NULL — never overwrites an admin's
 *  own edit made through Settings. */
async function seedDefaultInterviewPrompt(): Promise<void> {
  const row = await db.prepare("SELECT default_interview_prompt FROM app_settings WHERE id = 1").get<{ default_interview_prompt: string | null }>();
  if (row?.default_interview_prompt) return;
  await db.prepare("UPDATE app_settings SET default_interview_prompt = ? WHERE id = 1").run(SEED_DEFAULT_INTERVIEW_PROMPT);
  console.log("[startup] Seeded default Interview Instructions prompt into app_settings.");
}

// ---- Types ----

export type UserRole = "admin" | "hr" | "recruiter_eu" | "recruiter_usa" | "recruiter_ind";

export type UserRow = {
  id: number;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
  created_at: string;
};

export type PositionRow = {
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

export type SubmissionRow = {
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
  // The resume file's bytes themselves are deliberately NOT part of this row/type — they're large
  // (up to ~1.4MB base64'd) and only needed for an explicit download, never for a list or detail
  // view. has_resume_file is a cheap boolean so the UI knows whether to show a download button at
  // all, without ever pulling the blob unless the download route is actually hit.
  has_resume_file: boolean;
  interview_questions: string | null;
  sailotech_resume_format: string | null;
  sailotech_resume_format_hash: string | null;
  current_employer: string | null;
  total_experience: string | null;
  education: string | null;
  skills: string | null;
  certifications: string | null;
  ai_score: number | null;
  ai_reasoning: string | null;
  ai_above_threshold: number;
  ai_scored_at: string | null;
  ai_details: string | null;
  created_at: string;
  updated_at: string;
};

export type ListRow = {
  id: number;
  category: string;
  value: string;
  definition: string | null;
  sort_order: number;
};

/** Regions with a dedicated recruiter role. HR and Admin (null) see/manage every region, including
 *  "Nearshore". */
export const ROLE_REGION: Record<UserRole, string | null> = {
  admin: null,
  hr: null,
  recruiter_eu: "EU",
  recruiter_usa: "US",
  recruiter_ind: "India",
};

/** Roles that work the recruiting screens (Dashboard, Positions, Submissions, Shortlisted, Rejected,
 *  Summary, Workflow Pipeline). Admin has the same access as HR here, plus its own Administration
 *  section (Users/Lists/Role Access/Scoring Models/Currencies/Audit Log/Settings) — matching the
 *  reference portal, where the admin login sees everything at once rather than being walled off
 *  from recruiting data. */
export const STAFF_ROLES: UserRole[] = ["admin", "hr", "recruiter_eu", "recruiter_usa", "recruiter_ind"];

export const CLOSED_STATUSES = new Set(["Joined", "Rejected", "Withdrawn", "Closed"]);

// ---- Users ----

function decryptUserRow(row: UserRow): UserRow {
  return { ...row, email: decryptField(row.email)! };
}

/** Looks up by the deterministic HMAC blind index, not the encrypted `email` column directly —
 *  see hashForLookup in crypto.ts and migrateUserEmailEncryption above for why. */
export async function getUserByEmail(email: string): Promise<UserRow | undefined> {
  const row = await db.prepare("SELECT * FROM users WHERE email_lookup = ?").get<UserRow>(hashForLookup(email));
  return row ? decryptUserRow(row) : undefined;
}

export async function getUserById(id: number): Promise<UserRow | undefined> {
  const row = await db.prepare("SELECT * FROM users WHERE id = ?").get<UserRow>(id);
  return row ? decryptUserRow(row) : undefined;
}

export async function listUsers(): Promise<UserRow[]> {
  const rows = await db.prepare("SELECT * FROM users ORDER BY role, name").all<UserRow>();
  return rows.map(decryptUserRow);
}

export async function createUser(data: { email: string; password: string; name: string; role: UserRole }): Promise<UserRow> {
  const passwordHash = bcrypt.hashSync(data.password, 10);
  const normalizedEmail = data.email.toLowerCase();
  const info = await db
    .prepare("INSERT INTO users (email, email_lookup, password_hash, name, role) VALUES (?, ?, ?, ?, ?) RETURNING id")
    .run(encryptField(normalizedEmail), hashForLookup(normalizedEmail), passwordHash, data.name, data.role);
  return (await getUserById(info.lastInsertRowid))!;
}

export async function updateUser(id: number, data: { name?: string; role?: UserRole; password?: string }): Promise<UserRow | undefined> {
  const current = await getUserById(id);
  if (!current) return undefined;
  const passwordHash = data.password ? bcrypt.hashSync(data.password, 10) : current.password_hash;
  await db.prepare("UPDATE users SET name = @name, role = @role, password_hash = @passwordHash WHERE id = @id").run({
    id,
    name: data.name ?? current.name,
    role: data.role ?? current.role,
    passwordHash,
  });
  return getUserById(id);
}

export async function deleteUser(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM users WHERE id = ?").run(id);
  return info.changes > 0;
}

// ---- Positions ----

// jd_text can carry confidential business/role detail — encrypted at rest, transparent to every
// caller since it's decrypted right here at the row-mapping boundary, not scattered through
// routes or the AI matching code that needs the plaintext to build prompts.
function mapPositionRow(row: PositionRow): PositionRow {
  return { ...row, jd_text: decryptField(row.jd_text) };
}

export async function listPositions(): Promise<PositionRow[]> {
  return (await db.prepare("SELECT * FROM positions ORDER BY id").all<PositionRow>()).map(mapPositionRow);
}

export async function getPositionById(id: number): Promise<PositionRow | undefined> {
  const row = await db.prepare("SELECT * FROM positions WHERE id = ?").get<PositionRow>(id);
  return row ? mapPositionRow(row) : undefined;
}

export async function createPosition(data: {
  positionCode: string;
  position: string;
  roleType?: string | null;
  businessArea?: string | null;
  preferredRegion1?: string | null;
  preferredRegion2?: string | null;
  openings?: number;
  targetSubmissions?: number;
  priority?: string | null;
  positionStatus?: string;
  hiringManager?: string | null;
  notes?: string | null;
  jobId?: number | null;
  jdText?: string | null;
  jdFileName?: string | null;
  customer?: string | null;
  jdLibraryId?: number | null;
  interviewPrompt?: string | null;
}): Promise<PositionRow> {
  const info = await db
    .prepare(
      `INSERT INTO positions
       (position_code, position, role_type, business_area, preferred_region_1, preferred_region_2,
        openings, target_submissions, priority, position_status, hiring_manager, notes, job_id, jd_text, jd_file_name,
        customer, jd_library_id, interview_prompt)
       VALUES (@positionCode, @position, @roleType, @businessArea, @preferredRegion1, @preferredRegion2,
        @openings, @targetSubmissions, @priority, @positionStatus, @hiringManager, @notes, @jobId, @jdText, @jdFileName,
        @customer, @jdLibraryId, @interviewPrompt)
       RETURNING id`
    )
    .run({
      positionCode: data.positionCode,
      position: data.position,
      roleType: data.roleType ?? null,
      businessArea: data.businessArea ?? null,
      preferredRegion1: data.preferredRegion1 ?? null,
      preferredRegion2: data.preferredRegion2 ?? null,
      openings: data.openings ?? 1,
      targetSubmissions: data.targetSubmissions ?? 5,
      priority: data.priority ?? null,
      positionStatus: data.positionStatus ?? "Open",
      hiringManager: data.hiringManager ?? null,
      notes: data.notes ?? null,
      jobId: data.jobId ?? null,
      jdText: encryptField(data.jdText ?? null),
      jdFileName: data.jdFileName ?? null,
      customer: data.customer ?? null,
      jdLibraryId: data.jdLibraryId ?? null,
      interviewPrompt: data.interviewPrompt ?? null,
    });
  return (await getPositionById(info.lastInsertRowid))!;
}

export async function updatePosition(
  id: number,
  data: Partial<{
    positionCode: string;
    position: string;
    roleType: string | null;
    businessArea: string | null;
    preferredRegion1: string | null;
    preferredRegion2: string | null;
    openings: number;
    targetSubmissions: number;
    priority: string | null;
    positionStatus: string;
    hiringManager: string | null;
    notes: string | null;
    jobId: number | null;
    jdText: string | null;
    jdFileName: string | null;
    customer: string | null;
    jdLibraryId: number | null;
    interviewPrompt: string | null;
  }>
): Promise<PositionRow | undefined> {
  const current = await getPositionById(id);
  if (!current) return undefined;

  await db
    .prepare(
      `UPDATE positions SET
       position_code = @positionCode, position = @position, role_type = @roleType,
       business_area = @businessArea, preferred_region_1 = @preferredRegion1,
       preferred_region_2 = @preferredRegion2, openings = @openings,
       target_submissions = @targetSubmissions, priority = @priority,
       position_status = @positionStatus, hiring_manager = @hiringManager, notes = @notes,
       job_id = @jobId, jd_text = @jdText, jd_file_name = @jdFileName,
       customer = @customer, jd_library_id = @jdLibraryId, interview_prompt = @interviewPrompt,
       updated_at = now_utc_text()
     WHERE id = @id`
    )
    .run({
      id,
      positionCode: data.positionCode ?? current.position_code,
      position: data.position ?? current.position,
      roleType: data.roleType !== undefined ? data.roleType : current.role_type,
      businessArea: data.businessArea !== undefined ? data.businessArea : current.business_area,
      preferredRegion1: data.preferredRegion1 !== undefined ? data.preferredRegion1 : current.preferred_region_1,
      preferredRegion2: data.preferredRegion2 !== undefined ? data.preferredRegion2 : current.preferred_region_2,
      openings: data.openings ?? current.openings,
      targetSubmissions: data.targetSubmissions ?? current.target_submissions,
      priority: data.priority !== undefined ? data.priority : current.priority,
      positionStatus: data.positionStatus ?? current.position_status,
      hiringManager: data.hiringManager !== undefined ? data.hiringManager : current.hiring_manager,
      notes: data.notes !== undefined ? data.notes : current.notes,
      jobId: data.jobId !== undefined ? data.jobId : current.job_id,
      // current.jd_text is already decrypted (getPositionById does that) — re-encrypt whichever
      // value ends up being written, whether it's the new one or the unchanged existing one.
      jdText: encryptField(data.jdText !== undefined ? data.jdText : current.jd_text),
      jdFileName: data.jdFileName !== undefined ? data.jdFileName : current.jd_file_name,
      customer: data.customer !== undefined ? data.customer : current.customer,
      jdLibraryId: data.jdLibraryId !== undefined ? data.jdLibraryId : current.jd_library_id,
      interviewPrompt: data.interviewPrompt !== undefined ? data.interviewPrompt : current.interview_prompt,
    });
  return getPositionById(id);
}

export async function deletePosition(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM positions WHERE id = ?").run(id);
  return info.changes > 0;
}

// ---- Submissions ----

// resume_text, email, and phone are candidate PII — encrypted at rest, decrypted transparently
// right here so every other caller (routes, AI matching, exports) keeps working with plaintext.
function mapSubmissionRow(row: SubmissionRow): SubmissionRow {
  return {
    ...row,
    resume_text: decryptField(row.resume_text),
    email: decryptField(row.email),
    phone: decryptField(row.phone),
    sailotech_resume_format: decryptField(row.sailotech_resume_format),
  };
}

// Explicit column list, deliberately excluding resume_file_base64/resume_file_mime — see the
// has_resume_file comment on SubmissionRow. (candidate_region is used for a region-scope check
// wherever this row flows, so it stays; nothing here strips authorization, only the file bytes.)
const SUBMISSION_COLUMNS = `
  id, submission_code, submitted_on, candidate_name, email, phone, position_id, candidate_region,
  region_fit, current_location, work_authorization, availability_notice, source_vendor, recruiter_owner,
  recruiter_user_id, currency, resource_rate_hr, customer_rate_hr, status, interview_round, next_action,
  follow_up_date, comments, resume_link, candidate_id, match_id, resume_text, resume_file_name,
  ai_score, ai_reasoning, ai_above_threshold, ai_scored_at, ai_details, interview_questions,
  sailotech_resume_format, sailotech_resume_format_hash,
  current_employer, total_experience, education, skills, certifications, created_at, updated_at,
  (resume_file_base64 IS NOT NULL) AS has_resume_file
`;

export async function listSubmissions(filter?: { region?: string }): Promise<SubmissionRow[]> {
  const rows = filter?.region
    ? await db.prepare(`SELECT ${SUBMISSION_COLUMNS} FROM submissions WHERE candidate_region = @region ORDER BY id DESC`).all<SubmissionRow>({ region: filter.region })
    : await db.prepare(`SELECT ${SUBMISSION_COLUMNS} FROM submissions ORDER BY id DESC`).all<SubmissionRow>();
  return rows.map(mapSubmissionRow);
}

export async function getSubmissionById(id: number): Promise<SubmissionRow | undefined> {
  const row = await db.prepare(`SELECT ${SUBMISSION_COLUMNS} FROM submissions WHERE id = ?`).get<SubmissionRow>(id);
  return row ? mapSubmissionRow(row) : undefined;
}

/** The original uploaded resume file's bytes — fetched only when an explicit download is requested,
 *  never as part of a list/detail payload. Returns undefined if no file was ever attached. */
export async function getSubmissionResumeFile(
  id: number
): Promise<{ base64: string; mime: string | null; fileName: string | null; candidateRegion: string } | undefined> {
  const row = await db
    .prepare("SELECT resume_file_base64, resume_file_mime, resume_file_name, candidate_region FROM submissions WHERE id = ?")
    .get<{ resume_file_base64: string | null; resume_file_mime: string | null; resume_file_name: string | null; candidate_region: string }>(id);
  if (!row || !row.resume_file_base64) return undefined;
  return {
    base64: decryptField(row.resume_file_base64)!,
    mime: row.resume_file_mime,
    fileName: row.resume_file_name,
    candidateRegion: row.candidate_region,
  };
}

type SubmissionInput = {
  submittedOn?: string | null;
  candidateName: string;
  email?: string | null;
  phone?: string | null;
  positionId?: number | null;
  candidateRegion: string;
  regionFit?: string | null;
  currentLocation?: string | null;
  workAuthorization?: string | null;
  availabilityNotice?: string | null;
  sourceVendor?: string | null;
  recruiterOwner?: string | null;
  recruiterUserId?: number | null;
  currency?: string;
  resourceRateHr?: number | null;
  customerRateHr?: number | null;
  status?: string;
  interviewRound?: string | null;
  nextAction?: string | null;
  followUpDate?: string | null;
  comments?: string | null;
  resumeLink?: string | null;
  candidateId?: number | null;
  matchId?: number | null;
  resumeText?: string | null;
  resumeFileName?: string | null;
  // Only meaningful on create (see attachResumeFile for updating an existing submission's file) —
  // the original uploaded file, base64-encoded, so it can be downloaded again later.
  resumeFileBase64?: string | null;
  resumeFileMime?: string | null;
  currentEmployer?: string | null;
  totalExperience?: string | null;
  education?: string | null;
  skills?: string | null;
  certifications?: string | null;
};

export async function createSubmission(data: SubmissionInput): Promise<SubmissionRow> {
  const info = await db
    .prepare(
      `INSERT INTO submissions
       (submission_code, submitted_on, candidate_name, email, phone, position_id, candidate_region,
        region_fit, current_location, work_authorization, availability_notice, source_vendor,
        recruiter_owner, recruiter_user_id, currency, resource_rate_hr, customer_rate_hr, status,
        interview_round, next_action, follow_up_date, comments, resume_link, candidate_id, match_id,
        resume_text, resume_file_name, resume_file_base64, resume_file_mime,
        current_employer, total_experience, education, skills, certifications)
       VALUES ('', @submittedOn, @candidateName, @email, @phone, @positionId, @candidateRegion,
        @regionFit, @currentLocation, @workAuthorization, @availabilityNotice, @sourceVendor,
        @recruiterOwner, @recruiterUserId, @currency, @resourceRateHr, @customerRateHr, @status,
        @interviewRound, @nextAction, @followUpDate, @comments, @resumeLink, @candidateId, @matchId,
        @resumeText, @resumeFileName, @resumeFileBase64, @resumeFileMime,
        @currentEmployer, @totalExperience, @education, @skills, @certifications)
       RETURNING id`
    )
    .run({
      submittedOn: data.submittedOn ?? null,
      candidateName: data.candidateName,
      email: encryptField(data.email ?? null),
      phone: encryptField(data.phone ?? null),
      positionId: data.positionId ?? null,
      candidateRegion: data.candidateRegion,
      regionFit: data.regionFit ?? null,
      currentLocation: data.currentLocation ?? null,
      workAuthorization: data.workAuthorization ?? null,
      availabilityNotice: data.availabilityNotice ?? null,
      sourceVendor: data.sourceVendor ?? null,
      recruiterOwner: data.recruiterOwner ?? null,
      recruiterUserId: data.recruiterUserId ?? null,
      currency: data.currency ?? "USD",
      resourceRateHr: data.resourceRateHr ?? null,
      customerRateHr: data.customerRateHr ?? null,
      status: data.status ?? "New",
      interviewRound: data.interviewRound ?? null,
      nextAction: data.nextAction ?? null,
      followUpDate: data.followUpDate ?? null,
      comments: data.comments ?? null,
      resumeLink: data.resumeLink ?? null,
      candidateId: data.candidateId ?? null,
      matchId: data.matchId ?? null,
      resumeText: encryptField(data.resumeText ?? null),
      resumeFileName: data.resumeFileName ?? null,
      resumeFileBase64: encryptField(data.resumeFileBase64 ?? null),
      resumeFileMime: data.resumeFileMime ?? null,
      currentEmployer: data.currentEmployer ?? null,
      totalExperience: data.totalExperience ?? null,
      education: data.education ?? null,
      skills: data.skills ?? null,
      certifications: data.certifications ?? null,
    });
  const id = info.lastInsertRowid;
  const code = `SUB-${String(id).padStart(5, "0")}`;
  await db.prepare("UPDATE submissions SET submission_code = ? WHERE id = ?").run(code, id);
  return (await getSubmissionById(id))!;
}

/** Attaches (or replaces) the original resume file on an already-existing submission — kept
 *  separate from updateSubmission on purpose: that function's row snapshot never includes the file
 *  bytes at all (see SUBMISSION_COLUMNS), so a routine field edit can never accidentally clobber an
 *  already-attached file by re-saving a null over it. */
export async function attachResumeFile(id: number, data: { base64: string; mime: string | null; fileName: string | null }): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions SET resume_file_base64 = @base64, resume_file_mime = @mime,
       resume_file_name = COALESCE(@fileName, resume_file_name) WHERE id = @id`
    )
    .run({ id, base64: encryptField(data.base64), mime: data.mime, fileName: data.fileName });
}

/** Caches an AI-generated interview question set against the submission it was generated for. */
export async function updateInterviewQuestions(id: number, questions: string): Promise<void> {
  await db.prepare("UPDATE submissions SET interview_questions = ? WHERE id = ?").run(questions, id);
}

/** Persists the AI-reformatted Sailotech Resume structure alongside a hash of whatever it was
 *  built from, so the next download for this exact same source content can skip the AI call
 *  entirely (see sailotech_resume_format_hash in initTrackerSchema). */
export async function cacheSailotechResumeFormat(id: number, formatJson: string, sourceHash: string): Promise<void> {
  // The cached JSON is itself a full re-derivation of the candidate's resume content (name, work
  // history, etc.) — same PII as resume_text, so it's encrypted at rest the same way. The hash is
  // computed from the plaintext source fields, not secret, and needed as-is for the WHERE-less
  // equality check on read, so it stays unencrypted (deterministic hashing, not a lookup index).
  await db
    .prepare("UPDATE submissions SET sailotech_resume_format = ?, sailotech_resume_format_hash = ? WHERE id = ?")
    .run(encryptField(formatJson), sourceHash, id);
}

export async function updateSubmission(id: number, data: Partial<SubmissionInput>): Promise<SubmissionRow | undefined> {
  const current = await getSubmissionById(id);
  if (!current) return undefined;

  const next = {
    submittedOn: data.submittedOn !== undefined ? data.submittedOn : current.submitted_on,
    candidateName: data.candidateName ?? current.candidate_name,
    email: data.email !== undefined ? data.email : current.email,
    phone: data.phone !== undefined ? data.phone : current.phone,
    positionId: data.positionId !== undefined ? data.positionId : current.position_id,
    candidateRegion: data.candidateRegion ?? current.candidate_region,
    regionFit: data.regionFit !== undefined ? data.regionFit : current.region_fit,
    currentLocation: data.currentLocation !== undefined ? data.currentLocation : current.current_location,
    workAuthorization: data.workAuthorization !== undefined ? data.workAuthorization : current.work_authorization,
    availabilityNotice: data.availabilityNotice !== undefined ? data.availabilityNotice : current.availability_notice,
    sourceVendor: data.sourceVendor !== undefined ? data.sourceVendor : current.source_vendor,
    recruiterOwner: data.recruiterOwner !== undefined ? data.recruiterOwner : current.recruiter_owner,
    recruiterUserId: data.recruiterUserId !== undefined ? data.recruiterUserId : current.recruiter_user_id,
    currency: data.currency ?? current.currency,
    resourceRateHr: data.resourceRateHr !== undefined ? data.resourceRateHr : current.resource_rate_hr,
    customerRateHr: data.customerRateHr !== undefined ? data.customerRateHr : current.customer_rate_hr,
    status: data.status ?? current.status,
    interviewRound: data.interviewRound !== undefined ? data.interviewRound : current.interview_round,
    nextAction: data.nextAction !== undefined ? data.nextAction : current.next_action,
    followUpDate: data.followUpDate !== undefined ? data.followUpDate : current.follow_up_date,
    comments: data.comments !== undefined ? data.comments : current.comments,
    resumeLink: data.resumeLink !== undefined ? data.resumeLink : current.resume_link,
    candidateId: data.candidateId !== undefined ? data.candidateId : current.candidate_id,
    matchId: data.matchId !== undefined ? data.matchId : current.match_id,
    resumeText: data.resumeText !== undefined ? data.resumeText : current.resume_text,
    resumeFileName: data.resumeFileName !== undefined ? data.resumeFileName : current.resume_file_name,
    currentEmployer: data.currentEmployer !== undefined ? data.currentEmployer : current.current_employer,
    totalExperience: data.totalExperience !== undefined ? data.totalExperience : current.total_experience,
    education: data.education !== undefined ? data.education : current.education,
    skills: data.skills !== undefined ? data.skills : current.skills,
    certifications: data.certifications !== undefined ? data.certifications : current.certifications,
  };

  await db
    .prepare(
      `UPDATE submissions SET
       submitted_on = @submittedOn, candidate_name = @candidateName, email = @email, phone = @phone,
       position_id = @positionId, candidate_region = @candidateRegion, region_fit = @regionFit,
       current_location = @currentLocation, work_authorization = @workAuthorization,
       availability_notice = @availabilityNotice, source_vendor = @sourceVendor,
       recruiter_owner = @recruiterOwner, recruiter_user_id = @recruiterUserId, currency = @currency,
       resource_rate_hr = @resourceRateHr, customer_rate_hr = @customerRateHr, status = @status,
       interview_round = @interviewRound, next_action = @nextAction, follow_up_date = @followUpDate,
       comments = @comments, resume_link = @resumeLink, candidate_id = @candidateId, match_id = @matchId,
       resume_text = @resumeText, resume_file_name = @resumeFileName,
       current_employer = @currentEmployer, total_experience = @totalExperience, education = @education,
       skills = @skills, certifications = @certifications, updated_at = now_utc_text()
     WHERE id = @id`
    )
    .run({
      ...next,
      // current.email/phone/resume_text are already decrypted (getSubmissionById does that) —
      // re-encrypt whichever value ends up being written, new or unchanged.
      email: encryptField(next.email),
      phone: encryptField(next.phone),
      resumeText: encryptField(next.resumeText),
      id,
    });

  return getSubmissionById(id);
}

export async function deleteSubmission(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM submissions WHERE id = ?").run(id);
  return info.changes > 0;
}

export async function updateSubmissionScore(
  id: number,
  data: { score: number; reasoning: string; aboveThreshold: boolean; details?: string | null }
): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions SET ai_score = @score, ai_reasoning = @reasoning, ai_above_threshold = @aboveThreshold,
     ai_details = @details, ai_scored_at = now_utc_text() WHERE id = @id`
    )
    .run({ id, score: data.score, reasoning: data.reasoning, aboveThreshold: data.aboveThreshold ? 1 : 0, details: data.details ?? null });
}

export async function clearSubmissionScore(id: number): Promise<void> {
  await db
    .prepare("UPDATE submissions SET ai_score = NULL, ai_reasoning = NULL, ai_above_threshold = 0, ai_details = NULL, ai_scored_at = NULL WHERE id = ?")
    .run(id);
}

// ---- Lists (lookups) ----

export async function listAllListItems(): Promise<ListRow[]> {
  return db.prepare("SELECT * FROM lists ORDER BY category, sort_order, id").all<ListRow>();
}

export async function listItemsByCategory(category: string): Promise<ListRow[]> {
  return db.prepare("SELECT * FROM lists WHERE category = ? ORDER BY sort_order, id").all<ListRow>(category);
}

export async function createListItem(data: { category: string; value: string; definition?: string | null; sortOrder?: number }): Promise<ListRow> {
  const info = await db
    .prepare("INSERT INTO lists (category, value, definition, sort_order) VALUES (@category, @value, @definition, @sortOrder) RETURNING id")
    .run({ category: data.category, value: data.value, definition: data.definition ?? null, sortOrder: data.sortOrder ?? 0 });
  return (await db.prepare("SELECT * FROM lists WHERE id = ?").get<ListRow>(info.lastInsertRowid))!;
}

export async function updateListItem(id: number, data: { value?: string; definition?: string | null; sortOrder?: number }): Promise<ListRow | undefined> {
  const current = await db.prepare("SELECT * FROM lists WHERE id = ?").get<ListRow>(id);
  if (!current) return undefined;
  await db.prepare("UPDATE lists SET value = @value, definition = @definition, sort_order = @sortOrder WHERE id = @id").run({
    id,
    value: data.value ?? current.value,
    definition: data.definition !== undefined ? data.definition : current.definition,
    sortOrder: data.sortOrder ?? current.sort_order,
  });
  return db.prepare("SELECT * FROM lists WHERE id = ?").get<ListRow>(id);
}

export async function deleteListItem(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM lists WHERE id = ?").run(id);
  return info.changes > 0;
}

// ---- Derived business logic (mirrors the workbook's formulas) ----

export function computeMargin(resourceRateHr: number | null, customerRateHr: number | null): { marginHr: number | null; marginPct: number | null } {
  if (resourceRateHr == null || customerRateHr == null) return { marginHr: null, marginPct: null };
  const marginHr = customerRateHr - resourceRateHr;
  const marginPct = customerRateHr === 0 ? null : Math.round((marginHr / customerRateHr) * 1000) / 10;
  return { marginHr: Math.round(marginHr * 100) / 100, marginPct };
}

export type FollowUpHealth = "Overdue" | "Due Today" | "Due Soon" | "On Track" | "No Date" | "Closed";

const DUE_SOON_DAYS = 3;

export function computeFollowUpHealth(status: string, followUpDate: string | null): FollowUpHealth {
  if (CLOSED_STATUSES.has(status)) return "Closed";
  if (!followUpDate) return "No Date";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(followUpDate);
  due.setHours(0, 0, 0, 0);

  const diffDays = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return "Overdue";
  if (diffDays === 0) return "Due Today";
  if (diffDays <= DUE_SOON_DAYS) return "Due Soon";
  return "On Track";
}

// ---- Seed data (first boot only) ----

const DEFAULT_LISTS: Array<{ category: string; value: string; definition: string }> = [
  { category: "region", value: "Nearshore", definition: "Mexico / Latin America and approved nearshore locations" },
  { category: "region", value: "EU", definition: "European Union / Europe-based delivery" },
  { category: "region", value: "US", definition: "United States-based delivery" },
  { category: "region", value: "India", definition: "India-based delivery; replace if your fourth region differs" },

  { category: "candidate_status", value: "New", definition: "Profile received; review not started" },
  { category: "candidate_status", value: "Internal Screening", definition: "Internal qualification is in progress" },
  { category: "candidate_status", value: "Ready to Submit", definition: "Approved internally and ready for customer submission" },
  { category: "candidate_status", value: "Submitted to Customer", definition: "Profile has been formally submitted" },
  { category: "candidate_status", value: "Customer Review", definition: "Awaiting customer feedback" },
  { category: "candidate_status", value: "Interview Scheduled", definition: "Customer interview is scheduled" },
  { category: "candidate_status", value: "Interview 1 Complete", definition: "First customer interview completed" },
  { category: "candidate_status", value: "Interview 2 Complete", definition: "Second customer interview completed" },
  { category: "candidate_status", value: "Final Interview", definition: "Candidate is in the final interview stage" },
  { category: "candidate_status", value: "On Hold", definition: "Candidate or requirement is temporarily paused" },
  { category: "candidate_status", value: "Offer Extended", definition: "Offer or commercial confirmation is pending" },
  { category: "candidate_status", value: "Selected", definition: "Candidate selected; onboarding not complete" },
  { category: "candidate_status", value: "Joined", definition: "Candidate has joined / been deployed" },
  { category: "candidate_status", value: "Rejected", definition: "Candidate was not selected" },
  { category: "candidate_status", value: "Withdrawn", definition: "Candidate withdrew from the process" },
  { category: "candidate_status", value: "Closed", definition: "Submission is administratively closed" },

  { category: "work_authorization", value: "US Citizen / GC", definition: "Authorized for US work without sponsorship" },
  { category: "work_authorization", value: "H-1B / Transfer", definition: "US employment authorization requiring transfer or sponsorship" },
  { category: "work_authorization", value: "EAD / Other", definition: "Other US employment authorization" },
  { category: "work_authorization", value: "EU / UK Right to Work", definition: "Authorized in applicable European location" },
  { category: "work_authorization", value: "Nearshore Local", definition: "Local authorization in nearshore country" },
  { category: "work_authorization", value: "India Local", definition: "Authorized to work in India" },
  { category: "work_authorization", value: "Sponsorship Required", definition: "Requires sponsorship in the proposed region" },
  { category: "work_authorization", value: "Other", definition: "Record details in Comments" },

  { category: "currency", value: "USD", definition: "US Dollar" },
  { category: "currency", value: "EUR", definition: "Euro" },
  { category: "currency", value: "GBP", definition: "Pound Sterling" },
  { category: "currency", value: "INR", definition: "Indian Rupee" },
  { category: "currency", value: "MXN", definition: "Mexican Peso" },
  { category: "currency", value: "CAD", definition: "Canadian Dollar" },

  { category: "interview_round", value: "Not Scheduled", definition: "No interview scheduled" },
  { category: "interview_round", value: "Internal Screening", definition: "Internal Sailotech discussion" },
  { category: "interview_round", value: "Round 1", definition: "First customer round" },
  { category: "interview_round", value: "Round 2", definition: "Second customer round" },
  { category: "interview_round", value: "Final", definition: "Final customer round" },
  { category: "interview_round", value: "Client Panel", definition: "Panel or leadership discussion" },
  { category: "interview_round", value: "Completed", definition: "Interview process complete" },

  { category: "priority", value: "Critical", definition: "Immediate leadership attention" },
  { category: "priority", value: "High", definition: "Priority requirement" },
  { category: "priority", value: "Medium", definition: "Normal recruiting priority" },
  { category: "priority", value: "Low", definition: "Pipeline / future need" },

  { category: "position_status", value: "Open", definition: "Active sourcing and submissions" },
  { category: "position_status", value: "On Hold", definition: "Temporarily paused" },
  { category: "position_status", value: "Filled", definition: "Required hiring is complete" },
  { category: "position_status", value: "Closed", definition: "No further recruiting activity" },
];

const DEFAULT_USERS: Array<{ email: string; password: string; name: string; role: UserRole }> = [
  { email: "admin@sailotech.com", password: "Sailotech@Admin1", name: "System Admin", role: "admin" },
  { email: "hr@sailotech.com", password: "Sailotech@HR1", name: "HR Manager", role: "hr" },
  { email: "recruiter.eu@sailotech.com", password: "Sailotech@EU1", name: "EU Recruiter", role: "recruiter_eu" },
  { email: "recruiter.usa@sailotech.com", password: "Sailotech@USA1", name: "USA Recruiter", role: "recruiter_usa" },
  { email: "recruiter.ind@sailotech.com", password: "Sailotech@IND1", name: "India Recruiter", role: "recruiter_ind" },
];

export async function seedTrackerData(): Promise<void> {
  const userCount = (await db.prepare("SELECT COUNT(*) AS c FROM users").get<{ c: number }>())!.c;
  if (userCount === 0) {
    for (const u of DEFAULT_USERS) await createUser(u);
    console.log("[tracker] Seeded default users (see README for credentials)");
  } else {
    // Upgrading an existing deployment that predates the admin role: add one
    // rather than leaving Users/Lists/Role Access completely unreachable.
    const hasAdmin = await db.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get();
    if (!hasAdmin) {
      const seed = DEFAULT_USERS.find((u) => u.role === "admin")!;
      await createUser(seed);
      console.log(`[tracker] No admin account existed — seeded ${seed.email} (see README for credentials)`);
    }
  }

  // Positions are real recruiting data (created from uploaded JDs), so unlike
  // users/lists there is no placeholder seed here — an empty table just means
  // no positions have been added yet.

  const listCount = (await db.prepare("SELECT COUNT(*) AS c FROM lists").get<{ c: number }>())!.c;
  if (listCount === 0) {
    for (let i = 0; i < DEFAULT_LISTS.length; i++) await createListItem({ ...DEFAULT_LISTS[i], sortOrder: i });
    console.log("[tracker] Seeded default lookup lists");
  }
}

// ---- Audit Log ----

export type AuditActor = { id: number; email: string; role: UserRole } | null;

export type AuditLogRow = {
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

/**
 * One row per security-relevant event: every login attempt, and every create/update/delete on
 * Positions, Submissions, Users, and Lists. Called from route handlers, not buried in tracker-db's
 * own CRUD functions, so each call site can describe the action in its own words (and so a failed
 * login — which never reaches a CRUD function at all — still gets logged).
 */
export async function recordAudit(entry: {
  actor: AuditActor;
  action: string;
  entityType?: string;
  entityId?: number | null;
  details?: string | null;
  ipAddress?: string | null;
}): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_log (user_id, user_email, user_role, action, entity_type, entity_id, details, ip_address)
     VALUES (@userId, @userEmail, @userRole, @action, @entityType, @entityId, @details, @ipAddress)`
    )
    .run({
      userId: entry.actor?.id ?? null,
      userEmail: entry.actor?.email ?? null,
      userRole: entry.actor?.role ?? null,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      details: entry.details ?? null,
      ipAddress: entry.ipAddress ?? null,
    });
}

export async function listAuditLog(limit = 200): Promise<AuditLogRow[]> {
  return db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?").all<AuditLogRow>(limit);
}

/** Every audit-log entry recorded against one specific entity (e.g. a single JD Library row) —
 *  powers the JD Library detail page's "Version History" tab with real create/update/delete events
 *  rather than a fabricated version list. */
export async function listAuditLogForEntity(entityType: string, entityId: number): Promise<AuditLogRow[]> {
  return db
    .prepare("SELECT * FROM audit_log WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC")
    .all<AuditLogRow>(entityType, entityId);
}

// ---- Data Retention (manual purge — nothing is ever deleted automatically) ----

// "Joined" (a successful placement) is deliberately excluded from purge-eligibility — those are
// exactly the records a business wants to keep the longest, for reference/history.
const PURGEABLE_SUBMISSION_STATUSES = ["Rejected", "Withdrawn", "Closed"];
const PURGEABLE_POSITION_STATUS = "Closed";

/** Counts what a purge WOULD delete, without deleting anything — always call this before purgeOldRecords. */
export async function countPurgeCandidates(olderThanMonths: number): Promise<{ submissions: number; positions: number }> {
  const submissions = (
    await db
      .prepare(
        `SELECT COUNT(*) AS c FROM submissions
         WHERE status IN (${PURGEABLE_SUBMISSION_STATUSES.map(() => "?").join(",")})
           AND datetime(updated_at) < datetime('now', '-' || ? || ' months')`
      )
      .get<{ c: number }>(...PURGEABLE_SUBMISSION_STATUSES, olderThanMonths)
  )!.c;
  const positions = (
    await db
      .prepare(
        `SELECT COUNT(*) AS c FROM positions
         WHERE position_status = ? AND datetime(updated_at) < datetime('now', '-' || ? || ' months')`
      )
      .get<{ c: number }>(PURGEABLE_POSITION_STATUS, olderThanMonths)
  )!.c;
  return { submissions, positions };
}

/** Actually deletes what countPurgeCandidates counted. Hard delete — this is irreversible, which
 *  is exactly why it's a manual, explicit admin/HR action rather than anything scheduled. */
export async function purgeOldRecords(olderThanMonths: number): Promise<{ submissions: number; positions: number }> {
  const submissionsInfo = await db
    .prepare(
      `DELETE FROM submissions
       WHERE status IN (${PURGEABLE_SUBMISSION_STATUSES.map(() => "?").join(",")})
         AND datetime(updated_at) < datetime('now', '-' || ? || ' months')`
    )
    .run(...PURGEABLE_SUBMISSION_STATUSES, olderThanMonths);
  const positionsInfo = await db
    .prepare(
      `DELETE FROM positions
       WHERE position_status = ? AND datetime(updated_at) < datetime('now', '-' || ? || ' months')`
    )
    .run(PURGEABLE_POSITION_STATUS, olderThanMonths);
  return { submissions: submissionsInfo.changes, positions: positionsInfo.changes };
}

// ---- Scoring Config (admin-configurable AI scoring rubric) ----

export type ScoringConfigRow = {
  id: 1;
  mandatory_skills_weight: number;
  preferred_skills_weight: number;
  experience_education_weight: number;
  domain_expertise_weight: number;
  global_threshold: number;
  updated_at: string;
};

export async function getScoringConfig(): Promise<ScoringConfigRow> {
  return (await db.prepare("SELECT * FROM scoring_config WHERE id = 1").get<ScoringConfigRow>())!;
}

/** The four weights must sum to 100 — same rule the reference UI enforces ("Must total 100%").
 *  Checked here too so a direct API call can't bypass it, not just the form. */
export async function updateScoringConfig(data: {
  mandatorySkillsWeight: number;
  preferredSkillsWeight: number;
  experienceEducationWeight: number;
  domainExpertiseWeight: number;
  globalThreshold: number;
}): Promise<ScoringConfigRow> {
  const total = data.mandatorySkillsWeight + data.preferredSkillsWeight + data.experienceEducationWeight + data.domainExpertiseWeight;
  if (total !== 100) throw new Error(`Scoring weights must total 100% (got ${total}%)`);
  await db
    .prepare(
      `UPDATE scoring_config SET mandatory_skills_weight = @mandatorySkillsWeight,
       preferred_skills_weight = @preferredSkillsWeight, experience_education_weight = @experienceEducationWeight,
       domain_expertise_weight = @domainExpertiseWeight, global_threshold = @globalThreshold, updated_at = now_utc_text()
     WHERE id = 1`
    )
    .run(data);
  return getScoringConfig();
}

// ---- Currencies (with exchange rates, admin-managed) ----

export type CurrencyRow = { id: number; code: string; name: string; symbol: string; exchange_rate: number; status: string };

export async function listCurrencies(): Promise<CurrencyRow[]> {
  return db.prepare("SELECT * FROM currencies ORDER BY code").all<CurrencyRow>();
}

export async function createCurrency(data: { code: string; name: string; symbol: string; exchangeRate?: number }): Promise<CurrencyRow> {
  const info = await db
    .prepare("INSERT INTO currencies (code, name, symbol, exchange_rate) VALUES (@code, @name, @symbol, @exchangeRate) RETURNING id")
    .run({ code: data.code.toUpperCase(), name: data.name, symbol: data.symbol, exchangeRate: data.exchangeRate ?? 1 });
  return (await db.prepare("SELECT * FROM currencies WHERE id = ?").get<CurrencyRow>(info.lastInsertRowid))!;
}

export async function updateCurrency(
  id: number,
  data: Partial<{ name: string; symbol: string; exchangeRate: number; status: string }>
): Promise<CurrencyRow | undefined> {
  const current = await db.prepare("SELECT * FROM currencies WHERE id = ?").get<CurrencyRow>(id);
  if (!current) return undefined;
  await db
    .prepare("UPDATE currencies SET name = @name, symbol = @symbol, exchange_rate = @exchangeRate, status = @status WHERE id = @id")
    .run({
      id,
      name: data.name ?? current.name,
      symbol: data.symbol ?? current.symbol,
      exchangeRate: data.exchangeRate ?? current.exchange_rate,
      status: data.status ?? current.status,
    });
  return db.prepare("SELECT * FROM currencies WHERE id = ?").get<CurrencyRow>(id);
}

export async function deleteCurrency(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM currencies WHERE id = ?").run(id);
  return info.changes > 0;
}

// ---- App Settings (platform config previously hardcoded in .env/config.ts) ----

export type AppSettingsRow = {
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

export async function getAppSettings(): Promise<AppSettingsRow> {
  return (await db.prepare("SELECT * FROM app_settings WHERE id = 1").get<AppSettingsRow>())!;
}

export async function updateAppSettings(
  data: Partial<{
    openaiModel: string;
    sessionTimeoutHours: number;
    maxUploadMb: number;
    defaultCurrency: string;
    logoBase64: string | null;
    logoMime: string | null;
    defaultInterviewPrompt: string | null;
  }>
): Promise<AppSettingsRow> {
  const current = await getAppSettings();
  await db
    .prepare(
      `UPDATE app_settings SET openai_model = @openaiModel, session_timeout_hours = @sessionTimeoutHours,
       max_upload_mb = @maxUploadMb, default_currency = @defaultCurrency,
       logo_base64 = @logoBase64, logo_mime = @logoMime,
       default_interview_prompt = @defaultInterviewPrompt, updated_at = now_utc_text() WHERE id = 1`
    )
    .run({
      openaiModel: data.openaiModel ?? current.openai_model,
      sessionTimeoutHours: data.sessionTimeoutHours ?? current.session_timeout_hours,
      maxUploadMb: data.maxUploadMb ?? current.max_upload_mb,
      defaultCurrency: data.defaultCurrency ?? current.default_currency,
      logoBase64: data.logoBase64 !== undefined ? data.logoBase64 : current.logo_base64,
      logoMime: data.logoMime !== undefined ? data.logoMime : current.logo_mime,
      defaultInterviewPrompt: data.defaultInterviewPrompt !== undefined ? data.defaultInterviewPrompt : current.default_interview_prompt,
    });
  return getAppSettings();
}

// ---- HR Permissions (runtime-configurable, vs. only the static Role Access reference page) ----

export type HrPermissionsRow = {
  id: 1;
  view_rates_margins: number;
  download_resumes: number;
  override_ai_decisions: number;
  create_jds: number;
};

export async function getHrPermissions(): Promise<HrPermissionsRow> {
  return (await db.prepare("SELECT * FROM hr_permissions WHERE id = 1").get<HrPermissionsRow>())!;
}

export async function updateHrPermissions(
  data: Partial<{ viewRatesMargins: boolean; downloadResumes: boolean; overrideAiDecisions: boolean; createJds: boolean }>
): Promise<HrPermissionsRow> {
  const current = await getHrPermissions();
  const toInt = (v: boolean | undefined, fallback: number) => (v === undefined ? fallback : v ? 1 : 0);
  await db
    .prepare(
      `UPDATE hr_permissions SET view_rates_margins = @viewRatesMargins, download_resumes = @downloadResumes,
       override_ai_decisions = @overrideAiDecisions, create_jds = @createJds WHERE id = 1`
    )
    .run({
      viewRatesMargins: toInt(data.viewRatesMargins, current.view_rates_margins),
      downloadResumes: toInt(data.downloadResumes, current.download_resumes),
      overrideAiDecisions: toInt(data.overrideAiDecisions, current.override_ai_decisions),
      createJds: toInt(data.createJds, current.create_jds),
    });
  return getHrPermissions();
}

// ---- JD Library (reusable, versioned Job Descriptions — separate from a Position's own jd_text) ----

export type JdLibraryRow = {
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
  mandatory_skills: string | null;
  preferred_skills: string | null;
  education: string | null;
  interview_questions: string | null;
  created_at: string;
  updated_at: string;
};

function mapJdLibraryRow(row: JdLibraryRow): JdLibraryRow {
  return { ...row, jd_text: decryptField(row.jd_text) };
}

export async function listJdLibrary(): Promise<JdLibraryRow[]> {
  return (await db.prepare("SELECT * FROM jd_library ORDER BY id DESC").all<JdLibraryRow>()).map(mapJdLibraryRow);
}

export async function getJdLibraryById(id: number): Promise<JdLibraryRow | undefined> {
  const row = await db.prepare("SELECT * FROM jd_library WHERE id = ?").get<JdLibraryRow>(id);
  return row ? mapJdLibraryRow(row) : undefined;
}

/** The JD Library <-> Position link can be set from either side (a Position's own jd_library_id,
 *  or a JD entry's own position_id, set when a recruiter creates/edits a JD Library entry "for"
 *  an existing Position) — nothing keeps the two columns in sync with each other. This covers the
 *  position_id direction: the most recently updated JD entry pointing at this Position, if any.
 *  Callers that already have position.jd_library_id should try that first. */
export async function getJdLibraryByPositionId(positionId: number): Promise<JdLibraryRow | undefined> {
  const row = await db
    .prepare("SELECT * FROM jd_library WHERE position_id = ? ORDER BY updated_at DESC LIMIT 1")
    .get<JdLibraryRow>(positionId);
  return row ? mapJdLibraryRow(row) : undefined;
}

/** Resolves "the JD Library entry this Position is linked to," checking both directions of the
 *  link (position.jd_library_id first, then a JD entry whose own position_id points back at this
 *  Position) since nothing keeps the two columns in sync with each other. Shared by AI fit-scoring
 *  and interview-question generation so both actually see the same JD content. */
export async function resolveLinkedJdForPosition(position: PositionRow): Promise<JdLibraryRow | undefined> {
  if (position.jd_library_id) {
    const byId = await getJdLibraryById(position.jd_library_id);
    if (byId) return byId;
  }
  return getJdLibraryByPositionId(position.id);
}

export async function createJdLibraryEntry(data: {
  // Auto-generated (JD-00001-style, same convention as submission_code) — a caller-supplied value
  // is accepted for backward compatibility but ignored; the code is never something a recruiter
  // needs to type in.
  jdCode?: string;
  title: string;
  employmentType?: string | null;
  version?: string;
  threshold?: number | null;
  status?: string;
  jdText?: string | null;
  roleType?: string | null;
  businessArea?: string | null;
  minYearsExperience?: number | null;
  positionId?: number | null;
  mandatorySkills?: string | null;
  preferredSkills?: string | null;
  education?: string | null;
}): Promise<JdLibraryRow> {
  const info = await db
    .prepare(
      `INSERT INTO jd_library
       (jd_code, title, employment_type, version, threshold, status, jd_text, role_type, business_area,
        min_years_experience, position_id, mandatory_skills, preferred_skills, education)
       VALUES ('', @title, @employmentType, @version, @threshold, @status, @jdText, @roleType, @businessArea,
        @minYearsExperience, @positionId, @mandatorySkills, @preferredSkills, @education)
       RETURNING id`
    )
    .run({
      title: data.title,
      employmentType: data.employmentType ?? null,
      version: data.version ?? "v1",
      threshold: data.threshold ?? null,
      status: data.status ?? "Draft",
      jdText: encryptField(data.jdText ?? null),
      roleType: data.roleType ?? null,
      businessArea: data.businessArea ?? null,
      minYearsExperience: data.minYearsExperience ?? null,
      positionId: data.positionId ?? null,
      mandatorySkills: data.mandatorySkills ?? null,
      preferredSkills: data.preferredSkills ?? null,
      education: data.education ?? null,
    });
  const id = info.lastInsertRowid;
  const code = `JD-${String(id).padStart(5, "0")}`;
  await db.prepare("UPDATE jd_library SET jd_code = ? WHERE id = ?").run(code, id);
  return (await getJdLibraryById(id))!;
}

export async function updateJdLibraryEntry(
  id: number,
  data: Partial<{
    jdCode: string;
    title: string;
    employmentType: string | null;
    version: string;
    threshold: number | null;
    status: string;
    jdText: string | null;
    roleType: string | null;
    businessArea: string | null;
    minYearsExperience: number | null;
    positionId: number | null;
    mandatorySkills: string | null;
    preferredSkills: string | null;
    education: string | null;
  }>
): Promise<JdLibraryRow | undefined> {
  const current = await getJdLibraryById(id);
  if (!current) return undefined;
  await db
    .prepare(
      `UPDATE jd_library SET jd_code = @jdCode, title = @title, employment_type = @employmentType,
       version = @version, threshold = @threshold, status = @status, jd_text = @jdText,
       role_type = @roleType, business_area = @businessArea, min_years_experience = @minYearsExperience,
       position_id = @positionId, mandatory_skills = @mandatorySkills, preferred_skills = @preferredSkills,
       education = @education, updated_at = now_utc_text()
     WHERE id = @id`
    )
    .run({
      id,
      jdCode: data.jdCode ?? current.jd_code,
      title: data.title ?? current.title,
      employmentType: data.employmentType !== undefined ? data.employmentType : current.employment_type,
      version: data.version ?? current.version,
      threshold: data.threshold !== undefined ? data.threshold : current.threshold,
      status: data.status ?? current.status,
      jdText: encryptField(data.jdText !== undefined ? data.jdText : current.jd_text),
      roleType: data.roleType !== undefined ? data.roleType : current.role_type,
      businessArea: data.businessArea !== undefined ? data.businessArea : current.business_area,
      minYearsExperience: data.minYearsExperience !== undefined ? data.minYearsExperience : current.min_years_experience,
      positionId: data.positionId !== undefined ? data.positionId : current.position_id,
      mandatorySkills: data.mandatorySkills !== undefined ? data.mandatorySkills : current.mandatory_skills,
      preferredSkills: data.preferredSkills !== undefined ? data.preferredSkills : current.preferred_skills,
      education: data.education !== undefined ? data.education : current.education,
    });
  return getJdLibraryById(id);
}

export async function deleteJdLibraryEntry(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM jd_library WHERE id = ?").run(id);
  return info.changes > 0;
}

/** Caches an AI-generated interview question set for this JD's role in general — not tied to any
 *  one candidate, unlike the per-submission version in updateInterviewQuestions. */
export async function updateJdInterviewQuestions(id: number, questions: string): Promise<void> {
  await db.prepare("UPDATE jd_library SET interview_questions = ? WHERE id = ?").run(questions, id);
}

// ---- Interviews (structured record — round, schedule, interviewer(s), status — vs. the old
// single interview_round text field, which stays for backward-compatible quick display) ----

export type InterviewRow = {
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

export async function listInterviews(): Promise<InterviewRow[]> {
  return db.prepare("SELECT * FROM interviews ORDER BY scheduled_at DESC NULLS LAST, id DESC").all<InterviewRow>();
}

export async function listInterviewsForSubmission(submissionId: number): Promise<InterviewRow[]> {
  return db.prepare("SELECT * FROM interviews WHERE submission_id = ? ORDER BY scheduled_at DESC NULLS LAST, id DESC").all<InterviewRow>(submissionId);
}

export async function getInterviewById(id: number): Promise<InterviewRow | undefined> {
  return db.prepare("SELECT * FROM interviews WHERE id = ?").get<InterviewRow>(id);
}

export async function createInterview(data: {
  submissionId: number;
  round: string;
  scheduledAt?: string | null;
  interviewers?: string | null;
  status?: string;
  feedback?: string | null;
}): Promise<InterviewRow> {
  const info = await db
    .prepare(
      `INSERT INTO interviews (submission_id, round, scheduled_at, interviewers, status, feedback)
       VALUES (@submissionId, @round, @scheduledAt, @interviewers, @status, @feedback) RETURNING id`
    )
    .run({
      submissionId: data.submissionId,
      round: data.round,
      scheduledAt: data.scheduledAt ?? null,
      interviewers: data.interviewers ?? null,
      status: data.status ?? "Scheduled",
      feedback: data.feedback ?? null,
    });
  return (await getInterviewById(info.lastInsertRowid))!;
}

export async function updateInterview(
  id: number,
  data: Partial<{ round: string; scheduledAt: string | null; interviewers: string | null; status: string; feedback: string | null }>
): Promise<InterviewRow | undefined> {
  const current = await getInterviewById(id);
  if (!current) return undefined;
  await db
    .prepare(
      `UPDATE interviews SET round = @round, scheduled_at = @scheduledAt, interviewers = @interviewers,
       status = @status, feedback = @feedback, updated_at = now_utc_text() WHERE id = @id`
    )
    .run({
      id,
      round: data.round ?? current.round,
      scheduledAt: data.scheduledAt !== undefined ? data.scheduledAt : current.scheduled_at,
      interviewers: data.interviewers !== undefined ? data.interviewers : current.interviewers,
      status: data.status ?? current.status,
      feedback: data.feedback !== undefined ? data.feedback : current.feedback,
    });
  return getInterviewById(id);
}

export async function deleteInterview(id: number): Promise<boolean> {
  const info = await db.prepare("DELETE FROM interviews WHERE id = ?").run(id);
  return info.changes > 0;
}
