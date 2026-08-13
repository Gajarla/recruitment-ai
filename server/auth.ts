import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { CONFIG } from "./config";
import { getAppSettings, getUserById, type UserRole, type UserRow } from "./tracker-db";

const COOKIE_NAME = "sailotech_session";

export type AuthedUser = { id: number; email: string; name: string; role: UserRole };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthedUser;
    }
  }
}

function toAuthedUser(row: UserRow): AuthedUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

// Once HTTPS is actually configured, the session cookie should never be sendable over a plain
// HTTP fallback (there shouldn't be one — the app redirects everything to HTTPS — but this is
// the cookie's own guarantee, independent of that).
const isHttps = Boolean(CONFIG.SSL_CERT_PATH && CONFIG.SSL_KEY_PATH);

/** Session length is admin-editable at runtime (Admin -> Settings -> Session Timeout), falling
 *  back to the .env-based default if settings can't be read for any reason. */
export async function issueSessionCookie(res: Response, user: UserRow) {
  let hours = CONFIG.SESSION_DAYS * 24;
  try {
    hours = (await getAppSettings()).session_timeout_hours;
  } catch {
    // fall back to the .env default above
  }
  const token = jwt.sign(toAuthedUser(user), CONFIG.JWT_SECRET, { expiresIn: `${hours}h` });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    maxAge: hours * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(COOKIE_NAME, { secure: isHttps });
}

/** Reads the session cookie (if any) and attaches req.user — does not reject unauthenticated requests. */
export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) {
    try {
      const payload = jwt.verify(token, CONFIG.JWT_SECRET) as AuthedUser;
      // Re-check against the DB so a deleted/edited user can't keep using a stale token.
      const fresh = await getUserById(payload.id);
      if (fresh) req.user = toAuthedUser(fresh);
    } catch {
      // invalid/expired token — treat as unauthenticated
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Not authenticated" });
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: "Not authorized for this action" });
    next();
  };
}
