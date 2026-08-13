import { request } from "@/lib/api";

export type UserRole = "admin" | "hr" | "recruiter_eu" | "recruiter_usa" | "recruiter_ind";

export type AuthUser = {
  id: number;
  email: string;
  name: string;
  role: UserRole;
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  hr: "HR",
  recruiter_eu: "Recruiter — EU",
  recruiter_usa: "Recruiter — USA",
  recruiter_ind: "Recruiter — India",
};

export const ROLE_REGION: Record<UserRole, string | null> = {
  admin: null,
  hr: null,
  recruiter_eu: "EU",
  recruiter_usa: "US",
  recruiter_ind: "India",
};

/** Roles that work recruiting screens (Dashboard, Positions, Submissions, etc). Admin has the same
 *  access here as HR, plus its own Administration section — matching the reference portal, where
 *  the admin login sees everything at once. */
export const STAFF_ROLES: UserRole[] = ["admin", "hr", "recruiter_eu", "recruiter_usa", "recruiter_ind"];
/** Roles that manage system configuration (Users, Lists, Role Access, Scoring Models, Currencies,
 *  Audit Log, Settings). */
export const ADMIN_ROLES: UserRole[] = ["admin"];

/** HR-equivalent write access (create/edit Positions, JD Library, etc). Admin has the same
 *  create/edit capability as HR everywhere in the recruiting screens. */
export function isHrOrAdmin(role: UserRole | undefined): boolean {
  return role === "hr" || role === "admin";
}

export const authApi = {
  login: (email: string, password: string) =>
    request<AuthUser>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<AuthUser>("/auth/me"),
};
