# Sailotech Recruitment Submission Portal

One AI matching engine feeding two entry paths, themed in Sailotech's real brand (blue `#0072ed`,
gold `#E7B022` from the logo mark, Poppins typeface, and the actual Sailotech logo pulled from
sailotech.com):

1. **AI Matching (file-based)** — watches two input folders (candidate resumes, job descriptions), scores
   every JD × candidate pair with OpenAI (0–100%, 75% threshold), and sorts results into Shortlisted /
   Rejected / Summary automatically and continuously.
2. **Submission Tracker (document-driven entry)** — Positions (= JDs) and Submissions (= candidates) are
   created by clicking **New** and attaching a document: a JD file for a Position, a resume for a
   Submission. The document is parsed and its text sent to OpenAI, which extracts the structured fields
   (position/role/business area/notes, or candidate name/email/phone/location/work authorization/notice)
   directly into the form for review — nothing is saved until you verify/edit and hit Save. The moment a
   Submission is linked to a Position, the **same AI engine** scores that pair, weighing region fit, work
   authorization, rate reasonableness, and availability alongside the resume/JD text — not resume-text
   similarity alone — and the result lands in the **same** Shortlisted / Rejected / Summary screens, tagged
   "Submission" next to the "Resume Match" rows so both are visible together, ranked by score, without
   duplicating the review flow. A shortlisted AI match can also be **promoted** straight into a tracked
   Submission — rates, margin, interview rounds, status, and follow-up date — without re-typing candidate
   details.

Access is role-gated: **HR** sees and manages everything; **Recruiter (EU / USA / India)** accounts are
pinned to their region — they only ever see and edit Submissions for their own region, and can't touch
Positions, Lists, or delete AI-matching data.

## Setup

1. Install Postgres and create a database + user for this app (e.g. `sailotech`). Everything
   structured — Positions, Submissions, Users, audit log, and the AI-matching tables — lives there;
   nothing here uses SQLite.
2. Install dependencies:
   ```
   npm install
   ```
3. Copy `.env.example` to `.env`, set `DATABASE_URL` to point at the database from step 1, add your
   OpenAI API key, and set a real `JWT_SECRET` (a random one is generated for you in
   `.env.example`'s instructions):
   ```
   DATABASE_URL=postgres://sailotech:<password>@localhost:5432/sailotech
   OPENAI_API_KEY=sk-...
   JWT_SECRET=<a long random string>
   ```
4. Start the app (API + folder watcher + UI):
   ```
   npm run dev
   ```
   The UI opens at http://localhost:5173 (the API runs on port 4000 and is proxied automatically).
   On first boot the server creates every table in Postgres automatically — nothing to migrate by hand.

On first boot the server seeds 4 login accounts and the default lookup lists (regions/statuses/currencies/
etc. — all editable afterward from Lists). It does **not** seed any demo Positions or Submissions — those
start empty, ready for real JDs and resumes. **Change the seeded passwords** before using this outside a
local/dev setting — there is no self-service password reset in v1.

| Role | Email | Password |
|---|---|---|
| HR (full access) | `hr@sailotech.com` | `Sailotech@HR1` |
| Recruiter — EU | `recruiter.eu@sailotech.com` | `Sailotech@EU1` |
| Recruiter — USA | `recruiter.usa@sailotech.com` | `Sailotech@USA1` |
| Recruiter — India | `recruiter.ind@sailotech.com` | `Sailotech@IND1` |

## Navigation

A single flat sidebar (no section groups): Dashboard, Upload, Positions, Submissions, Shortlisted,
Rejected, Summary, Workflow Pipeline, Lists (HR-only), Users (HR-only). The sidebar itself stays fixed —
only the page content scrolls.

- **Dashboard** is the single landing screen — the two dashboards that used to exist separately (the
  tracker's own overview and a separate "Analytics" charts page) are now one page: AI Matching counts
  (candidates/JDs/shortlisted/rejected) and Submission Tracker counts (submissions/customer pipeline/
  interviews/overdue follow-ups), the Score Distribution / Outcomes by Job / Matches Over Time charts, a
  Recent Shortlist Matches list, a Position Coverage & Pipeline table (openings/target/gap per position),
  Submissions by Position and Region, Status Pipeline, and Follow-up Workload (Overdue / Due Today / Due
  Soon / On Track / No Date / Closed). Recruiters see the same layout scoped to their own region only.
- **Workflow Pipeline** is its own dedicated screen — what replaced the old "Analytics" nav slot. It's a
  grid of clickable tiles (Positions, Submissions, Shortlisted, Rejected, Summary, and Lists/Users for HR)
  each showing a live count and status caption; clicking one navigates straight to that screen.

## Submission Tracker

- **Positions** — click **Add Position** and either attach a JD file (PDF/DOCX/TXT) — its text is parsed
  and OpenAI extracts position title, role type, business area, and a notes summary directly into the form
  for you to review — or fill the form manually. Each position also has openings, target submissions,
  priority, status, hiring manager, and preferred region 1 & 2 (the form blocks setting them to the same
  region). HR-only to create, edit, or delete; everyone can view.
- **Submissions** — click **New** and attach a resume (PDF/DOCX/TXT); OpenAI extracts candidate name,
  email, phone, current location, work authorization, availability notice, and a comments summary directly
  into the form. Verify/edit, link a Position, and Save. Fields also cover region, rates (margin computed
  automatically), status, interview round, and follow-up tracking. Search, filter by position/status, sort,
  paginate, and export to CSV. **Import CSV** bulk-creates submissions from a file with the same column
  headers as the export (Position is matched by title) — partial success is reported (e.g. "12 imported, 2
  failed"). A recruiter's `candidateRegion` is always forced to their own region server-side, regardless of
  what the form or an imported row says — this can't be bypassed from the client. Creating or editing a
  submission with a position linked (re-)runs the AI fit score against that position automatically —
  synchronously for a single save, in the background for a bulk import (through the same concurrency
  limiter as file-based matching). Editing the position itself (region, JD, notes) re-scores every
  submission attached to it. The score, reasoning, and when it was last computed show as a read-only "AI
  Fit" card at the top of the Submission dialog.
- **Lists** (HR-only) — a clickable grid of categories (regions, candidate status, work authorization,
  currency, interview round, priority, position status); clicking one opens a dialog to view/add/edit/
  delete that category's values, matching the workbook's "Tracker Lists & Definitions" sheet. Non-HR
  visiting `/lists` directly gets an access-restricted screen, not the editor.
- **Users** (HR-only) — create additional recruiter/HR accounts, change a user's role, reset a password, or
  delete a user (you can't delete your own account). The Submission dialog's Recruiter/Owner field is a
  dropdown sourced from here for HR (recruiters just see their own name, locked).
- **Promote to Submission** — on any shortlisted AI match (Shortlisted page, or a candidate's match list),
  a "Promote to Submission" button opens a pre-filled Submission form (candidate name/email/phone from the
  match, position auto-selected if a Position is linked to that JD, region defaulted to the recruiter's own).
- **Quick Start** — a dismissible card on the Dashboard mirroring the workbook's onboarding steps; dismissal
  is remembered per browser (localStorage).

## AI Matching

```
data/
├── candidate-profiles/   ← drop resumes here (PDF, DOCX, TXT)
├── jds/                  ← drop job descriptions here (PDF, DOCX, TXT)
├── shortlisted/<job>/    ← auto-populated: candidates scoring ≥ 75% for that job
├── rejected/<job>/       ← auto-populated: candidates scoring < 75% for that job, but shortlisted elsewhere
├── rejected/_unmatched/  ← auto-populated: candidates that didn't clear the bar for ANY job on file
└── summary/              ← auto-populated: summary.csv + one JSON file per candidate
```

Everything structured (matching data, tracker data, users, audit log) lives in Postgres —
`DATABASE_URL` in `.env` points at it. Only the resume/JD files themselves stay on disk under `data/`.

- **Drop files directly** into `data/candidate-profiles/` and `data/jds/` — they're picked up within about a
  second and matched against everything already on file, in both directions. Uploading through the **Upload**
  page writes into the same folders, so the result is identical either way.
- A candidate can be shortlisted for one job and rejected for another at the same time — status is tracked
  per JD–candidate pair. A candidate who doesn't clear the threshold for **any** job gets one consolidated,
  AI-synthesized reason in `rejected/_unmatched/` instead of a separate rejection per job.
- While a pair is still being scored, it shows a live gold **"Matching…"** badge instead of appearing blank.
- Every list page has a search box, sortable columns, pagination, and CSV export; every row opens a detail
  dialog. HR can delete candidates/JDs (cascades DB rows + files); recruiters have read/write access to
  everything else (upload, notes, profile edits) but not destructive deletes.
- **Shortlisted / Rejected / Summary are merged views.** Each row carries a "Resume Match" or "Submission"
  source badge and opens the right detail dialog for where it came from (`MatchDetailDialog` for a
  resume<->JD match, the Submission dialog — with its AI Fit card — for a tracker submission), but both sit
  in the same sortable, exportable table. A promoted candidate can legitimately appear twice — once from
  their original resume screen, once from the formal tracked submission with pricing — since those are two
  distinct evaluations, not duplicates to be merged away.

## Configuration

All in `.env` (see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | — | required, Postgres connection string — everything is stored here |
| `DATABASE_SSL` | `false` | set `true` if your Postgres requires TLS (most self-hosted installs don't) |
| `OPENAI_API_KEY` | — | required, used for match scoring and document field extraction |
| `OPENAI_MODEL` | `gpt-5` | model used to score each JD × candidate pair and extract fields |
| `MATCH_THRESHOLD` | `75` | percentage score at/above which a match is "shortlisted" |
| `PORT` | `4000` | API server port |
| `JWT_SECRET` | dev-only placeholder | signs login session cookies — **refuses to start in production if left as the placeholder or under 32 chars** |
| `ENCRYPTION_KEY` | — | strongly recommended, encrypts candidate PII (resumes, email, phone) and JD text at rest |
| `CLAMD_HOST` / `CLAMD_PORT` | — / `3310` | required, ClamAV daemon for antivirus scanning — every upload is blocked until this is reachable |
| `SSL_CERT_PATH` / `SSL_KEY_PATH` / `HTTPS_PORT` | — / — / `443` | optional, serve directly over HTTPS instead of plain HTTP |

## Production build

```
npm run build
npm start
```

## Known limitations (v1, by design)

- Login sessions are a signed JWT in an httpOnly cookie, 7-day expiry — no password reset, no MFA, no audit
  log of who changed what. Fine for a small internal team; revisit before wider rollout.
- Supported resume/JD formats: PDF, DOCX, TXT. Legacy binary `.doc` is not parsed.
- The UI polls the API every ~5–10s rather than pushing over a websocket — simple and reliable at this scale.
- Recruiters are scoped by a fixed region-per-role mapping (EU/USA/India); "Nearshore"-region submissions are
  HR-only since no Nearshore recruiter role was requested. A recruiter's *region* (which is really their role)
  isn't reassignable from the Users page — only name, role, and password are; changing EU→USA for an existing
  account means deleting and recreating it.
- The Dashboard's Customer Pipeline / Interviews / Offer-Selected definitions (which statuses count toward
  each) are my own reasonable mapping, not a formula from the workbook (which only had raw zeros) — revisit
  if Sailotech's actual definitions differ. Same for the 3-day "Due Soon" follow-up window.
- Document extraction leaves a field blank rather than guessing when the source text doesn't clearly state
  it (e.g. no work-authorization mention in a resume) — always reviewed before saving, never auto-saved.
- Every new JD or candidate is matched against **everything** on file (capped at 3 concurrent OpenAI calls) —
  fine for typical recruiting volumes (dozens to low hundreds of profiles), proportionally slower/costlier
  beyond that.
- In-flight "Matching…" status and a fully-unmatched candidate's synthesized reason are both self-healing
  (recomputed from the DB) rather than perfectly durable across a mid-scoring restart — a UI/cost convenience,
  not a correctness issue.
- A Submission's AI fit score doesn't have its own "Matching…" progress badge (unlike file-based matching) —
  a single save is fast enough to just await, and a bulk import's background scores simply appear as the UI's
  existing ~10s poll picks them up. A submission with no position linked, or one whose position was just
  changed and hasn't been re-scored yet, shows no score rather than a stale one.
- Positions don't have their own target/budget rate field, so the AI's rate assessment for a Submission is a
  general "is this rate reasonable" judgment (informed by the resource-vs-customer rate spread), not a
  comparison against a defined benchmark.
