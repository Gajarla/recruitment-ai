import { Router } from "express";
import rateLimit from "express-rate-limit";
import { clearSessionCookie, issueSessionCookie, requireAuth, verifyPassword } from "./auth";
import { getUserByEmail, recordAudit } from "./tracker-db";

export const authRouter = Router();

// Brute-force protection: 10 attempts per IP per 15 minutes, counting only failed attempts (a
// legitimate user who logs in successfully doesn't burn down their own budget). Failed attempts
// are already audit-logged (see below) — this adds the actual throttle on top of that visibility.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: "Too many login attempts. Please wait a few minutes and try again." },
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password) return res.status(400).json({ error: "email and password are required" });

  const user = await getUserByEmail(String(email));
  if (!user || !verifyPassword(String(password), user.password_hash)) {
    await recordAudit({
      actor: null,
      action: "login_failed",
      details: `Attempted login as ${String(email)}`,
      ipAddress: req.ip,
    });
    return res.status(401).json({ error: "Invalid email or password" });
  }

  await issueSessionCookie(res, user);
  await recordAudit({
    actor: { id: user.id, email: user.email, role: user.role },
    action: "login",
    ipAddress: req.ip,
  });
  res.json({ id: user.id, email: user.email, name: user.name, role: user.role });
});

authRouter.post("/logout", async (req, res) => {
  clearSessionCookie(res);
  if (req.user) {
    await recordAudit({ actor: req.user, action: "logout", ipAddress: req.ip });
  }
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json(req.user);
});
