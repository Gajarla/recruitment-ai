import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Building2, ChevronLeft, FileText, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { toast } from "sonner";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { useAuth } from "@/contexts/AuthContext";
import { isHrOrAdmin } from "@/lib/auth-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PositionDialog } from "@/pages/Positions";
import { SubmissionDialog } from "@/components/SubmissionDialog";

const STATUS_TONE: Record<string, "success" | "secondary" | "outline"> = {
  Open: "success",
  Filled: "secondary",
};

const PRIORITY_PILL: Record<string, string> = {
  High: "bg-red-100 text-red-700",
  Medium: "bg-amber-100 text-amber-700",
  Low: "bg-slate-100 text-slate-600",
};

const INTERVIEW_STATUSES = new Set(["Interview Scheduled", "Interview 1 Complete", "Interview 2 Complete", "Final Interview"]);
const INTERNAL_ONLY_STATUSES = new Set(["New", "Internal Screening", "Ready to Submit"]);

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border/50 last:border-0 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-right">{value ?? "—"}</span>
    </div>
  );
}

function StatCol({ value, label, tone }: { value: number; label: string; tone?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-2">
      <span className={`font-display text-2xl font-bold tabular-nums ${tone ?? ""}`}>{value}</span>
      <span className="text-[11px] uppercase tracking-wide text-muted-foreground text-center">{label}</span>
    </div>
  );
}

export default function PositionDetail() {
  const { id } = useParams<{ id: string }>();
  const positionId = Number(id);
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const isHr = isHrOrAdmin(user?.role);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [addingCandidate, setAddingCandidate] = useState(false);
  const [tab, setTab] = useState<"details" | "jd" | "candidates">("details");

  const { data: position, isLoading } = useQuery({
    queryKey: ["positions", positionId],
    queryFn: () => trackerApi.position(positionId),
  });
  const { data: allPositions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  const { data: submissions } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions });
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });

  const remove = useMutation({
    mutationFn: () => trackerApi.deletePosition(positionId),
    onSuccess: () => {
      toast.success("Position deleted");
      queryClient.invalidateQueries({ queryKey: ["positions"] });
      navigate("/positions");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const linkedSubmissions = useMemo(() => (submissions ?? []).filter((s) => s.position_id === positionId), [submissions, positionId]);

  const stats = useMemo(() => {
    const total = linkedSubmissions.length;
    const passedScreen = linkedSubmissions.filter((s) => s.ai_above_threshold).length;
    const rejected = linkedSubmissions.filter(
      (s) => (s.ai_score != null && !s.ai_above_threshold) || s.status === "Rejected" || s.status === "Withdrawn"
    ).length;
    const submitted = linkedSubmissions.filter((s) => !INTERNAL_ONLY_STATUSES.has(s.status)).length;
    const interviewing = linkedSubmissions.filter((s) => INTERVIEW_STATUSES.has(s.status)).length;
    const joined = linkedSubmissions.filter((s) => s.status === "Joined").length;
    return { total, passedScreen, rejected, submitted, interviewing, joined };
  }, [linkedSubmissions]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!position) {
    return (
      <div className="space-y-4">
        <Button variant="outline" onClick={() => navigate("/positions")}><ChevronLeft className="size-4" /> Back to Positions</Button>
        <p className="text-sm text-muted-foreground">Position not found.</p>
      </div>
    );
  }

  const target = position.target_submissions || 0;
  const coveragePct = target > 0 ? Math.min(100, Math.round((stats.submitted / target) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <button onClick={() => navigate("/positions")} className="text-muted-foreground hover:text-foreground -ml-1 mb-1" aria-label="Back to Positions">
            <ChevronLeft className="size-5" />
          </button>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight break-words">{position.position}</h1>
            <Badge variant={STATUS_TONE[position.position_status] ?? "secondary"} className="lowercase">{position.position_status}</Badge>
            {position.priority && (
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${PRIORITY_PILL[position.priority] ?? "bg-secondary text-secondary-foreground"}`}>
                {position.priority} priority
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-sm text-muted-foreground flex-wrap">
            {position.business_area && <span className="flex items-center gap-1"><Building2 className="size-3.5" /> {position.business_area}</span>}
            <span className="flex items-center gap-1">
              <MapPin className="size-3.5" /> {[position.preferred_region_1, position.preferred_region_2].filter(Boolean).join(" / ") || "Global"}
            </span>
            <span>{position.position_code}</span>
          </div>
        </div>
        {isHr && (
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="icon"
              className="text-destructive hover:text-destructive"
              onClick={() => window.confirm("Delete this position? Linked submissions will be kept but unlinked.") && remove.mutate()}
              disabled={remove.isPending}
              aria-label="Delete position"
            >
              <Trash2 className="size-4" />
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/jd-library?positionId=${positionId}`}><FileText className="size-3.5" /> Create JD</Link>
            </Button>
            <Button variant="gold" onClick={() => setAddingCandidate(true)}>
              <Plus className="size-3.5" /> Add Candidates
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <p className="font-display text-base font-semibold">Coverage to Target</p>
              <p className="text-sm text-muted-foreground mt-0.5">{stats.submitted} submitted of {target} target</p>
            </div>
            <span className="font-display text-3xl font-bold text-gold">{coveragePct}%</span>
          </div>
          <div className="mt-3 h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-gold transition-all" style={{ width: `${coveragePct}%` }} />
          </div>
          <div className="mt-5 grid grid-cols-3 sm:grid-cols-6 gap-2 divide-x divide-border/60">
            <StatCol value={stats.total} label="Total Profiles" />
            <StatCol value={stats.passedScreen} label="Passed Screen" tone="text-gold" />
            <StatCol value={stats.rejected} label="Rejected" tone="text-destructive" />
            <StatCol value={stats.submitted} label="Submitted" tone="text-blue-600" />
            <StatCol value={stats.interviewing} label="Interviewing" tone="text-purple-600" />
            <StatCol value={stats.joined} label="Joined" tone="text-success" />
          </div>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="details">Position Details</TabsTrigger>
          <TabsTrigger value="jd">Job Descriptions</TabsTrigger>
          <TabsTrigger value="candidates">Candidates</TabsTrigger>
        </TabsList>

        <div className="mt-4">
          <TabsContent value="details" className="m-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between mb-3">
                    <p className="font-display text-base font-semibold">Core Information</p>
                    {isHr && (
                      <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                        <Pencil className="size-3.5" /> Edit
                      </Button>
                    )}
                  </div>
                  <Fact label="Role Type" value={position.role_type} />
                  <Fact label="Customer" value={position.customer || "Internal / N/A"} />
                  <Fact label="Hiring Manager" value={position.hiring_manager || "Not assigned"} />
                  <Fact label="Openings" value={position.openings} />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-6">
                  <p className="font-display text-base font-semibold mb-3">Notes</p>
                  {position.notes ? (
                    <p className="text-sm whitespace-pre-wrap">{position.notes}</p>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">No notes provided for this position.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="jd" className="m-0">
            <Card>
              <CardContent className="pt-6">
                <p className="font-display text-base font-semibold mb-3">Job Description</p>
                {position.jd_text ? (
                  <>
                    {position.jd_file_name && <p className="text-xs text-muted-foreground mb-2">From: {position.jd_file_name}</p>}
                    <div className="rounded-lg border border-border/70 bg-muted/30 p-4 max-h-96 overflow-y-auto text-sm whitespace-pre-wrap">
                      {position.jd_text}
                    </div>
                  </>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    No job description attached yet.{" "}
                    {isHr && <Link href={`/jd-library?positionId=${positionId}`} className="text-gold underline underline-offset-2">Create one in the JD Library</Link>}
                    {isHr && ", or open Edit to paste one directly."}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="candidates" className="m-0">
            <Card>
              <CardContent className="pt-6">
                {linkedSubmissions.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">No candidates linked to this position yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Candidate</TableHead>
                          <TableHead>Region</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>AI Fit</TableHead>
                          <TableHead>Follow-up</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {linkedSubmissions.map((s: Submission) => (
                          <TableRow key={s.id} className="cursor-pointer" onClick={() => navigate(`/submissions/${s.id}`)}>
                            <TableCell className="font-medium whitespace-nowrap text-gold">{s.candidate_name}</TableCell>
                            <TableCell>{s.candidate_region}</TableCell>
                            <TableCell className="whitespace-nowrap">{s.status}</TableCell>
                            <TableCell>
                              {s.ai_score != null ? (
                                <Badge variant={s.ai_above_threshold ? "success" : "destructive"}>{s.ai_score}%</Badge>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">{s.follow_up_health}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </div>
      </Tabs>

      {editing && (
        <PositionDialog
          openId={positionId}
          onClose={() => setEditing(false)}
          isHr={isHr}
          positions={allPositions ?? []}
          lists={lists}
          onSaved={() => {
            queryClient.invalidateQueries({ queryKey: ["positions"] });
            queryClient.invalidateQueries({ queryKey: ["positions", positionId] });
          }}
        />
      )}

      {addingCandidate && (
        <SubmissionDialog
          isNew
          prefillPositionId={positionId}
          onClose={() => setAddingCandidate(false)}
        />
      )}
    </div>
  );
}
