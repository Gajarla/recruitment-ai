import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard,
  ClipboardList,
  ListChecks,
  CheckCircle2,
  XCircle,
  FileText,
  Workflow,
  Settings2,
  UserCog,
  ShieldCheck,
  ScrollText,
  LogOut,
  Menu,
  X,
  BookMarked,
  CalendarClock,
  Clock3,
  BarChart3,
  Coins,
  SlidersHorizontal,
  Users,
  ChevronDown,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { ADMIN_ROLES, ROLE_LABELS, STAFF_ROLES, type UserRole } from "@/lib/auth-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ProcessingBadge } from "@/components/ProcessingBadge";

type NavLink = { type: "link"; href: string; label: string; icon: LucideIcon; roles: UserRole[] };
type NavGroup = { type: "group"; label: string; roles: UserRole[]; items: Array<{ href: string; label: string; icon: LucideIcon }> };
type NavCollapsible = { type: "collapsible"; label: string; roles: UserRole[]; icon: LucideIcon; items: Array<{ href: string; label: string; icon: LucideIcon }> };
type NavEntry = NavLink | NavGroup | NavCollapsible;

// Recruiting screens are visible to every staff role, admin included (STAFF_ROLES already
// contains "admin") — the Administration section below is the one thing that stays admin-only,
// matching the reference portal where the admin login sees both at once.
const NAV: NavEntry[] = [
  { type: "link", href: "/", label: "Dashboard", icon: LayoutDashboard, roles: STAFF_ROLES },
  { type: "link", href: "/positions", label: "Positions", icon: ClipboardList, roles: STAFF_ROLES },
  { type: "link", href: "/jd-library", label: "Job Descriptions", icon: BookMarked, roles: STAFF_ROLES },
  {
    type: "group",
    label: "Candidates",
    roles: STAFF_ROLES,
    items: [
      { href: "/candidates", label: "All Candidates", icon: Users },
      { href: "/shortlisted", label: "Selected", icon: CheckCircle2 },
      { href: "/rejected", label: "Rejected", icon: XCircle },
      { href: "/summary", label: "Summary", icon: FileText },
      { href: "/submissions", label: "Submissions", icon: ListChecks },
    ],
  },
  { type: "link", href: "/workflow", label: "Workflow Pipeline", icon: Workflow, roles: STAFF_ROLES },
  { type: "link", href: "/interviews", label: "Interviews", icon: CalendarClock, roles: STAFF_ROLES },
  { type: "link", href: "/follow-ups", label: "Follow-ups", icon: Clock3, roles: STAFF_ROLES },
  { type: "link", href: "/reports", label: "Reports", icon: BarChart3, roles: STAFF_ROLES },
  {
    type: "collapsible",
    label: "Administration",
    roles: ADMIN_ROLES,
    icon: Settings2,
    items: [
      { href: "/users", label: "Users", icon: UserCog },
      { href: "/lists", label: "Lists", icon: Settings2 },
      { href: "/role-access", label: "Role Access", icon: ShieldCheck },
      { href: "/scoring-models", label: "Scoring Models", icon: SlidersHorizontal },
      { href: "/currencies", label: "Currencies", icon: Coins },
      { href: "/audit-log", label: "Audit Log", icon: ScrollText },
      { href: "/settings", label: "Settings", icon: Settings2 },
    ],
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user, logout } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [adminExpanded, setAdminExpanded] = useState(true);
  const { data: stats } = useQuery({
    queryKey: ["stats"],
    queryFn: api.stats,
    refetchInterval: 5000,
  });

  const items = NAV.filter((item) => user && item.roles.includes(user.role));

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Mobile top bar — hidden at lg: and up, where the sidebar is always visible instead. */}
      <div className="lg:hidden fixed inset-x-0 top-0 z-40 flex items-center gap-3 h-14 px-4 bg-sidebar text-sidebar-foreground border-b border-sidebar-border">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open menu"
          className="p-1.5 -ml-1.5 rounded-md hover:bg-sidebar-accent"
        >
          <Menu className="size-5" />
        </button>
        <img src="/sailotech-icon.svg" alt="" className="h-6 w-auto shrink-0" />
        <h1 className="font-display text-sm font-bold tracking-wide uppercase">Sailotech</h1>
      </div>

      {/* Backdrop — mobile only, closes the drawer on tap outside it. */}
      {mobileNavOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "w-64 shrink-0 bg-sidebar text-sidebar-foreground flex flex-col h-screen",
          "fixed inset-y-0 left-0 z-50 transition-transform duration-200 lg:static lg:translate-x-0",
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="px-5 py-6 border-b border-sidebar-border shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <img src="/sailotech-icon.svg" alt="" className="h-8 w-auto shrink-0" />
              <div className="min-w-0">
                <h1 className="font-display text-[1.05rem] font-bold leading-tight tracking-wide uppercase">Sailotech</h1>
                <p className="text-[10px] text-neutral-500 leading-none mt-0.5">Transform Forward, Faster</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close menu"
              className="lg:hidden p-1 rounded-md hover:bg-sidebar-accent shrink-0"
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="mt-3.5 rounded-md bg-gold/15 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#8a6b1f]">
            Recruitment &amp; Submission Tracker
          </p>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-0.5">
          {items.map((entry) => {
            if (entry.type === "link") {
              return (
                <NavLinkItem key={entry.href} href={entry.href} label={entry.label} icon={entry.icon} active={location === entry.href} onNavigate={() => setMobileNavOpen(false)} />
              );
            }
            if (entry.type === "group") {
              return (
                <div key={entry.label} className="pt-3 first:pt-0">
                  <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-sidebar-foreground/40">{entry.label}</p>
                  {entry.items.map(({ href, label, icon }) => (
                    <NavLinkItem key={href} href={href} label={label} icon={icon} active={location === href} onNavigate={() => setMobileNavOpen(false)} />
                  ))}
                </div>
              );
            }
            const Icon = entry.icon;
            return (
              <div key={entry.label} className="pt-3 first:pt-0">
                <button
                  type="button"
                  onClick={() => setAdminExpanded((e) => !e)}
                  className="w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-sidebar-foreground/40 hover:text-sidebar-foreground/70"
                >
                  <Icon className="size-3.5" />
                  <span className="flex-1 text-left">{entry.label}</span>
                  {adminExpanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                </button>
                {adminExpanded &&
                  entry.items.map(({ href, label, icon }) => (
                    <NavLinkItem key={href} href={href} label={label} icon={icon} active={location === href} onNavigate={() => setMobileNavOpen(false)} />
                  ))}
              </div>
            );
          })}
        </nav>

        <div className="shrink-0">
          {(stats?.pending ?? 0) > 0 && (
            <div className="px-4 pb-1">
              <ProcessingBadge count={stats?.pending ?? 0} label="Matching in progress" className="w-full justify-center py-1.5" />
            </div>
          )}

          <div className="p-4 border-t border-sidebar-border space-y-2 text-xs text-sidebar-foreground/60">
            <div className="flex items-center justify-between">
              <span>Positions</span>
              <Badge variant="secondary">{stats?.totalPositions ?? "–"}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Submissions</span>
              <Badge variant="secondary">{stats?.totalSubmissions ?? "–"}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Shortlisted</span>
              <Badge variant="success">{(stats?.shortlisted ?? 0) + (stats?.shortlistedSubmissions ?? 0)}</Badge>
            </div>
          </div>

          {user && (
            <div className="p-4 border-t border-sidebar-border">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{user.name}</p>
                  <p className="text-[11px] text-sidebar-foreground/50 truncate">{ROLE_LABELS[user.role]}</p>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 shrink-0 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                      aria-label="Log out"
                    >
                      <LogOut className="size-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <span className="flex size-10 items-center justify-center rounded-full bg-gold/15 mb-1">
                        <LogOut className="size-4 text-gold" />
                      </span>
                      <AlertDialogTitle>Log out of Sailotech?</AlertDialogTitle>
                      <AlertDialogDescription>
                        You will need to sign in again to access the portal.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction variant="gold" onClick={() => logout()}>
                        Log Out
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          )}
        </div>
      </aside>
      <main className="flex-1 min-w-0 h-screen overflow-y-auto pt-14 lg:pt-0">
        {/* No centering max-width — the reference portal's content area fills the
            available width next to the sidebar rather than capping and centering. */}
        <div className="w-full p-4 sm:p-6 lg:p-10">{children}</div>
      </main>
    </div>
  );
}

function NavLinkItem({
  href,
  label,
  icon: Icon,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        "group relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150",
        active
          ? "bg-sidebar-primary text-sidebar-primary-foreground"
          : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
      )}
    >
      <Icon className="size-4" />
      {label}
    </Link>
  );
}
