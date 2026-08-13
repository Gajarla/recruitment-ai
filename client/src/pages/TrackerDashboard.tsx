import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, CheckCircle2, Send, Users2, X } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "wouter";
import { api } from "@/lib/api";
import { trackerApi, type TrackerDashboard as TrackerDashboardData } from "@/lib/tracker-api";
import { isScoredSubmission, matchToMatchLike, submissionToMatchLike, type MatchLike } from "@/lib/matchLike";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { ProcessingBadge } from "@/components/ProcessingBadge";
import { useAuth } from "@/contexts/AuthContext";
import { isHrOrAdmin } from "@/lib/auth-api";

// recharts is a sizable dependency used only here — keep it out of every other page's bundle.
const ScoreDistributionChart = lazy(() =>
  import("@/components/charts/ScoreDistributionChart").then((m) => ({ default: m.ScoreDistributionChart }))
);
const OutcomesByJobChart = lazy(() =>
  import("@/components/charts/OutcomesByJobChart").then((m) => ({ default: m.OutcomesByJobChart }))
);
const MatchesOverTimeChart = lazy(() =>
  import("@/components/charts/MatchesOverTimeChart").then((m) => ({ default: m.MatchesOverTimeChart }))
);
const PositionStatusChart = lazy(() =>
  import("@/components/charts/PositionStatusChart").then((m) => ({ default: m.PositionStatusChart }))
);

function ChartFallback() {
  return <Skeleton className="h-[240px] w-full" />;
}

const QUICK_START_DISMISSED_KEY = "sailotech_quickstart_dismissed";

const QUICK_START_STEPS = [
  "Position Setup: attach a JD file (or fill the form) and confirm targets — fields auto-fill from the document.",
  "Submissions: click New and attach a resume; fields extract automatically, then verify and save.",
  "AI matching runs automatically, weighing region, rate, work authorization and availability alongside resume fit.",
  "Maintain Next Action and Follow-up Date to drive the overdue workload view.",
  "Use the Workflow Pipeline screen to jump straight to Shortlisted, Rejected or Summary outcomes.",
];

const KPI_CARDS: Array<{
  label: string;
  icon: typeof Users2;
  tint: string;
  value: (d: TrackerDashboardData, pending: number) => number;
  sub: (d: TrackerDashboardData, pending: number) => string;
}> = [
  {
    label: "Total Profiles",
    icon: Users2,
    tint: "bg-blue-500/10 text-blue-600",
    value: (d) => d.stats.totalSubmissions,
    sub: (_d, pending) => `Awaiting processing: ${pending}`,
  },
  {
    label: "Submitted to Customer",
    icon: Send,
    tint: "bg-emerald-500/10 text-emerald-600",
    value: (d) => d.stats.pastScreening,
    sub: (d) => `In interview: ${d.stats.interviews}`,
  },
  {
    label: "Selected / Joined",
    icon: CheckCircle2,
    tint: "bg-success/10 text-success",
    value: (d) => d.stats.selectedOrJoined,
    sub: (d) => `Joined: ${d.stats.joined}`,
  },
  {
    label: "Open Positions",
    icon: Briefcase,
    tint: "bg-gold/15 text-[#8a6b1f]",
    value: (d) => d.stats.openPositions,
    sub: (d) => `Filled: ${d.stats.filledPositions}`,
  },
];

const FOLLOW_UP_TONE: Record<string, "destructive" | "gold" | "success" | "secondary" | "outline"> = {
  Overdue: "destructive",
  "Due Today": "gold",
  "Due Soon": "gold",
  "On Track": "success",
  "No Date": "outline",
  Closed: "secondary",
};

export default function TrackerDashboard() {
  const { user } = useAuth();
  const isHr = isHrOrAdmin(user?.role);
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["tracker", "dashboard"],
    queryFn: trackerApi.dashboard,
    refetchInterval: 10000,
  });
  const { data: pending } = useQuery({ queryKey: ["pending"], queryFn: api.pending, refetchInterval: 5000 });
  const { data: allMatches } = useQuery({ queryKey: ["matches", "all"], queryFn: () => api.matches(), refetchInterval: 5000 });
  const { data: submissions } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions, refetchInterval: 5000 });

  // One merged view of every AI-scored pairing, whichever of the two entry
  // paths (uploaded resume<->JD, or a tracked Submission) it came from — so
  // the charts below reflect all real activity, not just the legacy
  // file-based flow.
  const combinedMatches = useMemo<MatchLike[]>(() => {
    const resume = (allMatches ?? []).map(matchToMatchLike);
    const tracker = (submissions ?? []).filter(isScoredSubmission).map(submissionToMatchLike);
    return [...resume, ...tracker];
  }, [allMatches, submissions]);

  const recentShortlisted = useMemo(
    () =>
      [...combinedMatches]
        .filter((m) => m.aboveThreshold)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [combinedMatches]
  );

  const [quickStartDismissed, setQuickStartDismissed] = useState(
    () => localStorage.getItem(QUICK_START_DISMISSED_KEY) === "1"
  );
  const dismissQuickStart = () => {
    localStorage.setItem(QUICK_START_DISMISSED_KEY, "1");
    setQuickStartDismissed(true);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Executive Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-1">Real-time recruitment overview by Position, Submissions and Status.</p>
      </div>

      <div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {KPI_CARDS.map(({ label, icon: Icon, tint, value, sub }) => (
            <Card key={label} className="gap-2.5">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-0">
                <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
                <span className={`flex size-8 items-center justify-center rounded-full ${tint}`}>
                  <Icon className="size-4" />
                </span>
              </CardHeader>
              <CardContent className="space-y-0.5">
                {isLoading || !data ? (
                  <Skeleton className="h-9 w-16" />
                ) : (
                  <>
                    <div className="font-display text-3xl font-bold tabular-nums">{value(data, pending?.length ?? 0)}</div>
                    <p className="text-xs text-muted-foreground">{sub(data, pending?.length ?? 0)}</p>
                  </>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Position Status</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading || !data ? (
            <Skeleton className="h-72 w-full" />
          ) : (
            <Suspense fallback={<ChartFallback />}>
              <PositionStatusChart
                positionStatus={data.positionStatus}
                stageTotals={data.stageTotals}
                stageOrder={data.stageOrder}
                regions={data.regions}
                onRefresh={() => queryClient.invalidateQueries({ queryKey: ["tracker", "dashboard"] })}
              />
            </Suspense>
          )}
        </CardContent>
      </Card>

      {pending && pending.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base font-display">Matching in progress</CardTitle>
            <ProcessingBadge count={pending.length} label="Live" />
          </CardHeader>
          <CardContent className="space-y-2">
            {pending.slice(0, 6).map((p) => (
              <div
                key={`${p.candidateId}-${p.jobId}`}
                className="flex items-center justify-between border-b border-border/70 last:border-0 pb-2.5 last:pb-0 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-medium">{p.candidateName || "Candidate"}</span>
                  <span className="text-muted-foreground"> × {p.jobTitle}</span>
                </div>
                {p.status === "error" ? (
                  <Badge variant="destructive">Retry failed</Badge>
                ) : (
                  <Badge variant="gold">Scoring…</Badge>
                )}
              </div>
            ))}
            {pending.length > 6 && (
              <p className="text-xs text-muted-foreground pt-1">+{pending.length - 6} more pair(s) in the queue</p>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="font-display text-base">Score Distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<ChartFallback />}>
              <ScoreDistributionChart matches={combinedMatches} />
            </Suspense>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-display text-base">Outcomes by Position</CardTitle>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<ChartFallback />}>
              <OutcomesByJobChart matches={combinedMatches} />
            </Suspense>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Matches Over Time</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<ChartFallback />}>
            <MatchesOverTimeChart matches={combinedMatches} />
          </Suspense>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Recent Shortlist Matches</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {recentShortlisted.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No shortlisted matches yet. Attach a JD to a{" "}
              <Link href="/positions" className="text-primary underline underline-offset-2">Position</Link> and a
              resume to a <Link href="/candidates" className="text-primary underline underline-offset-2">Candidate</Link>{" "}
              to get started.
            </p>
          ) : (
            recentShortlisted.slice(0, 8).map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between border-b border-border/70 last:border-0 pb-3 last:pb-0"
              >
                <div>
                  <div className="font-medium">{m.candidateName}</div>
                  <div className="text-sm text-muted-foreground">{m.jobTitle}</div>
                </div>
                <Badge variant="success">{m.score}%</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Position Coverage &amp; Pipeline</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Position</TableHead>
                  <TableHead>Preferred 1</TableHead>
                  <TableHead>Preferred 2</TableHead>
                  <TableHead>Openings</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Cust. Pipeline</TableHead>
                  <TableHead>Interviews</TableHead>
                  <TableHead>Offer/Selected</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead>Gap to Target</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.positionCoverage.map((p) => (
                  <TableRow key={p.positionId}>
                    <TableCell className="font-medium whitespace-nowrap">{p.position}</TableCell>
                    <TableCell className="text-muted-foreground">{p.preferredRegion1 || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{p.preferredRegion2 || "—"}</TableCell>
                    <TableCell>{p.openings}</TableCell>
                    <TableCell>{p.target}</TableCell>
                    <TableCell>{p.total}</TableCell>
                    <TableCell>{p.customerPipeline}</TableCell>
                    <TableCell>{p.interviews}</TableCell>
                    <TableCell>{p.offerSelected}</TableCell>
                    <TableCell>{p.joined}</TableCell>
                    <TableCell>
                      <Badge variant={p.gapToTarget > 0 ? "outline" : "success"}>{p.gapToTarget}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Submissions by Position and Region</CardTitle>
        </CardHeader>
        <CardContent>
            {isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Position</TableHead>
                    {isHr ? (
                      <>
                        <TableHead>Nearshore</TableHead>
                        <TableHead>EU</TableHead>
                        <TableHead>US</TableHead>
                        <TableHead>India</TableHead>
                        <TableHead>Total</TableHead>
                      </>
                    ) : (
                      <TableHead>Total ({data?.scope})</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.regionBreakdown.map((r) => (
                    <TableRow key={r.position}>
                      <TableCell className="font-medium whitespace-nowrap">{r.position}</TableCell>
                      {isHr ? (
                        <>
                          <TableCell>{r.Nearshore}</TableCell>
                          <TableCell>{r.EU}</TableCell>
                          <TableCell>{r.US}</TableCell>
                          <TableCell>{r.India}</TableCell>
                          <TableCell className="font-medium">{r.total}</TableCell>
                        </>
                      ) : (
                        <TableCell className="font-medium">{r.total}</TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Follow-up Workload</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {Object.entries(data?.followUpWorkload ?? {}).map(([health, count]) => (
                <div key={health} className="flex flex-col items-center gap-1.5 rounded-lg border border-border/70 py-3">
                  <Badge variant={FOLLOW_UP_TONE[health] ?? "secondary"} className="text-base px-2.5">{count}</Badge>
                  <span className="text-xs text-muted-foreground text-center">{health}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Status Pipeline</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : Object.keys(data?.statusPipeline ?? {}).length === 0 ? (
            <p className="text-sm text-muted-foreground">No submissions yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {Object.entries(data?.statusPipeline ?? {}).map(([status, count]) => (
                <div key={status} className="flex items-center justify-between rounded-lg border border-border/70 px-3 py-2.5">
                  <span className="text-sm text-muted-foreground">{status}</span>
                  <span className="font-display font-bold tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Recruiter Performance</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : !data?.recruiterPerformance.length ? (
            <p className="text-sm text-muted-foreground">No submissions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Recruiter</TableHead>
                    <TableHead>Total Profiles</TableHead>
                    <TableHead>Submissions</TableHead>
                    <TableHead>Selected</TableHead>
                    <TableHead>Avg Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.recruiterPerformance.map((r) => (
                    <TableRow key={r.recruiter}>
                      <TableCell className="font-medium whitespace-nowrap">{r.recruiter}</TableCell>
                      <TableCell>{r.totalProfiles}</TableCell>
                      <TableCell>{r.submissions}</TableCell>
                      <TableCell className="text-success font-medium">{r.selected}</TableCell>
                      <TableCell>{r.avgScore != null ? `${r.avgScore}%` : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {!quickStartDismissed && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="font-display text-base">Quick Start</CardTitle>
            <Button size="icon" variant="ghost" className="size-7" onClick={dismissQuickStart} aria-label="Dismiss">
              <X className="size-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside">
              {QUICK_START_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
