import { useQuery } from "@tanstack/react-query";
import { Clock3, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";

const TABS = ["All Active", "Overdue", "Due Today", "Due Soon", "On Track"] as const;
type Tab = (typeof TABS)[number];

const HEALTH_TONE: Record<string, "destructive" | "gold" | "success" | "secondary" | "outline"> = {
  Overdue: "destructive",
  "Due Today": "gold",
  "Due Soon": "gold",
  "On Track": "success",
  "No Date": "outline",
  Closed: "secondary",
};

/** "All Active" = anything still needing recruiter attention — excludes rows with no follow-up
 *  date set at all and rows whose submission has already reached a closed-out status. */
function isActive(s: Submission): boolean {
  return s.follow_up_health !== "No Date" && s.follow_up_health !== "Closed";
}

function matchesTab(s: Submission, tab: Tab): boolean {
  if (tab === "All Active") return isActive(s);
  return s.follow_up_health === tab;
}

export default function FollowUps() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>("All Active");
  const [search, setSearch] = useState("");

  const { data: submissions, isLoading } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions, refetchInterval: 10000 });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (submissions ?? [])
      .filter((s) => matchesTab(s, tab))
      .filter((s) => !q || s.candidate_name.toLowerCase().includes(q) || (s.position?.position ?? "").toLowerCase().includes(q))
      .sort((a, b) => (a.follow_up_date || "9999").localeCompare(b.follow_up_date || "9999"));
  }, [submissions, tab, search]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { "All Active": 0, Overdue: 0, "Due Today": 0, "Due Soon": 0, "On Track": 0 };
    for (const s of submissions ?? []) {
      if (isActive(s)) c["All Active"]++;
      if (s.follow_up_health === "Overdue") c.Overdue++;
      if (s.follow_up_health === "Due Today") c["Due Today"]++;
      if (s.follow_up_health === "Due Soon") c["Due Soon"]++;
      if (s.follow_up_health === "On Track") c["On Track"]++;
    }
    return c;
  }, [submissions]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Follow-ups Queue</h1>
        <p className="text-sm text-muted-foreground mt-1">Track pending actions and recruiter follow-ups.</p>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search follow-ups…" className="pl-8" />
          </div>

          <div className="flex items-center gap-1 border-b border-border/60">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  tab === t
                    ? t === "Overdue"
                      ? "border-destructive text-destructive"
                      : "border-gold text-gold-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {t} <span className="text-xs text-muted-foreground">({counts[t]})</span>
              </button>
            ))}
          </div>

          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground py-10 text-center flex flex-col items-center gap-2">
              <Clock3 className="size-6 text-muted-foreground/50" />
              No follow-ups found for this category.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Due Date</TableHead>
                    <TableHead>Health</TableHead>
                    <TableHead>Candidate &amp; Position</TableHead>
                    <TableHead>Action Description</TableHead>
                    <TableHead>Owner</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((s) => (
                    <TableRow key={s.id} onClick={() => navigate(`/submissions/${s.id}`)} className="cursor-pointer">
                      <TableCell className="whitespace-nowrap">{s.follow_up_date || "No date"}</TableCell>
                      <TableCell><Badge variant={HEALTH_TONE[s.follow_up_health] ?? "secondary"}>{s.follow_up_health}</Badge></TableCell>
                      <TableCell className="whitespace-nowrap">
                        <p className="font-medium text-gold">{s.candidate_name}</p>
                        <p className="text-xs text-muted-foreground">{s.position?.position || "—"}</p>
                      </TableCell>
                      <TableCell className="max-w-sm truncate text-muted-foreground">{s.next_action || "—"}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{s.recruiter_owner || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
