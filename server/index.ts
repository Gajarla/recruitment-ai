import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { attachUser, requireAuth } from "./auth";
import { authRouter } from "./auth-routes";
import { CONFIG } from "./config";
import { initSchema } from "./db"; // AI-matching pipeline tables — created before the watcher/routes touch them
import { reconcileAllCandidates } from "./pipeline";
import { router } from "./routes";
import { initTrackerSchema, seedTrackerData } from "./tracker-db";
import { trackerRouter } from "./tracker-routes";
import { startWatchers } from "./watcher";

// A single async route handler that forgets a try/catch (e.g. a plain `await someDbCall()` with
// no wrapper) turns any transient failure — a dropped Postgres connection, a network blip — into
// an *unhandled promise rejection*. Node 15+ terminates the whole process for those by default,
// which took the entire server down (and every other in-flight request/user with it) for what
// should have been a single failed request. This is the same "don't let one bad request kill
// everyone" intent as the pg Pool's own `pool.on("error", ...)` handler below — just covering the
// other place a rejection can end up uncaught. The specific request that triggered this still
// fails (the client sees a hung connection rather than a clean 500), but the process — and every
// other user's session — survives.
process.on("unhandledRejection", (reason) => {
  console.error("[server] Unhandled promise rejection (that one request failed; server is staying up):", reason);
});

if (!CONFIG.OPENAI_API_KEY) {
  console.warn(
    "[startup] OPENAI_API_KEY is not set. Copy .env.example to .env and add your key, " +
      "otherwise matching requests will fail."
  );
}

if (!CONFIG.CLAMD_HOST) {
  console.warn(
    "[startup] CLAMD_HOST is not set — antivirus scanning is mandatory, so every Position and " +
      "Submission document upload will be BLOCKED until ClamAV is installed and CLAMD_HOST/CLAMD_PORT " +
      "are set in .env."
  );
}

if (!CONFIG.ENCRYPTION_KEY) {
  console.warn(
    "[startup] ENCRYPTION_KEY is not set — candidate PII (resumes, email, phone) and JD text are " +
      "being stored UNENCRYPTED. Generate one with: " +
      "node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\" and set it in .env."
  );
}

// A forgeable session token is a total authentication bypass (anyone who knows this exact
// well-known default string can mint a valid cookie for any user, including admin) — this refuses
// to start in production rather than just warning, since "warn and start anyway" is exactly how
// this specific mistake makes it to a live server unnoticed.
const WEAK_JWT_SECRETS = ["dev-only-insecure-secret-change-me", "change-me-to-a-long-random-string"];
if (process.env.NODE_ENV === "production") {
  if (WEAK_JWT_SECRETS.includes(CONFIG.JWT_SECRET) || CONFIG.JWT_SECRET.length < 32) {
    console.error(
      "[startup] JWT_SECRET is missing, left as the placeholder, or too short (<32 chars). Refusing " +
        "to start in production — anyone could forge a valid login session. Generate one with: " +
        "node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\" and set it in .env."
    );
    process.exit(1);
  }
}

// db-client.ts already exits the process if DATABASE_URL is unset — everything below can assume a
// working Postgres connection is available.
console.log("[startup] Connecting to Postgres and preparing schema...");
await initSchema();
await initTrackerSchema();
await seedTrackerData();
console.log("[startup] Schema ready.");

const app = express();
// Standard hardening headers (X-Content-Type-Options, X-Frame-Options, Strict-Transport-Security
// once HTTPS is on, etc.). CSP is left off for now — turning it on blind (without first auditing
// every inline script/style and asset origin this app actually uses) risks silently breaking the
// UI rather than protecting it; the other headers below don't have that failure mode.
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(cookieParser());
app.use(attachUser);

app.use("/api/auth", authRouter);
app.use("/api", requireAuth, trackerRouter);
app.use("/api", requireAuth, router);

// Surface multer/other route errors as JSON instead of an HTML stack trace.
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[api]", err);
  // Multer's own "File too large" doesn't mention the actual limit — give the real number instead.
  // This is the static 10 MB hard ceiling (see fileValidation.ts) — the admin-configured limit
  // (Settings -> Max Upload Size, default 1 MB) is enforced separately, dynamically, right after.
  const message = (err as { code?: string }).code === "LIMIT_FILE_SIZE" ? "File is too large. Maximum allowed is 10 MB." : err.message;
  res.status(400).json({ error: message });
});

if (process.env.NODE_ENV === "production") {
  const publicDir = path.resolve(CONFIG.PATHS.root, "dist", "public");
  app.use(express.static(publicDir));
  app.get("*", (_req, res) => res.sendFile(path.join(publicDir, "index.html")));
}

startWatchers();

if (CONFIG.SSL_CERT_PATH && CONFIG.SSL_KEY_PATH) {
  const cert = fs.readFileSync(CONFIG.SSL_CERT_PATH);
  const key = fs.readFileSync(CONFIG.SSL_KEY_PATH);
  https.createServer({ cert, key }, app).listen(CONFIG.HTTPS_PORT, () => {
    console.log(`[server] Listening on https://recruitment-ai.sailotech.com:${CONFIG.HTTPS_PORT}`);
  });
  // Plain HTTP stays up too, purely to redirect anyone who lands on it to HTTPS — the app itself
  // is never served over it.
  express()
    .use((req, res) => res.redirect(301, `https://${req.hostname}:${CONFIG.HTTPS_PORT}${req.originalUrl}`))
    .listen(CONFIG.PORT, () => {
      console.log(`[server] Redirecting http://recruitment-ai.sailotech.com:${CONFIG.PORT} -> https://recruitment-ai.sailotech.com:${CONFIG.HTTPS_PORT}`);
    });
} else {
  app.listen(CONFIG.PORT, () => {
    console.log(`[server] Candidate Matching Portal API listening on http://recruitment-ai.sailotech.com:${CONFIG.PORT}`);
  });
}

// Self-heals any candidate/JD that was routed under older logic (source
// files unchanged, so the watcher alone wouldn't re-trigger this).
reconcileAllCandidates().catch((error) => {
  console.error("[startup] Failed to reconcile existing candidates:", error);
});
