import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchInput } from "@/components/SearchInput";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const STATUS_TONE: Record<string, "gold" | "success" | "destructive" | "secondary"> = {
  Scheduled: "gold",
  Completed: "success",
  Cancelled: "destructive",
  "No Show": "destructive",
};

const STATUS_FILTERS = ["All", "Scheduled", "Completed", "Cancelled", "No Show"];

function ScheduleInterviewDialog({ submissions, onClose }: { submissions: Submission[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [submissionId, setSubmissionId] = useState<string>("");
  const [round, setRound] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [interviewers, setInterviewers] = useState("");

  const create = useMutation({
    mutationFn: () =>
      trackerApi.createInterview({
        submissionId: Number(submissionId),
        round,
        scheduledAt: scheduledAt || null,
        interviewers: interviewers || null,
      }),
    onSuccess: () => {
      toast.success("Interview scheduled");
      queryClient.invalidateQueries({ queryKey: ["interviews"] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">Schedule Interview</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1.5">Candidate</Label>
            <Select value={submissionId} onValueChange={setSubmissionId}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select a candidate…" /></SelectTrigger>
              <SelectContent>
                {submissions.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>
                    {s.candidate_name} — {s.position?.position ?? "No position"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5">Round</Label>
            <Input placeholder="e.g. Technical L1" value={round} onChange={(e) => setRound(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5">Scheduled At</Label>
            <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5">Interviewer(s)</Label>
            <Input placeholder="e.g. Jane Doe, John Smith" value={interviewers} onChange={(e) => setInterviewers(e.target.value)} />
          </div>
          <Button onClick={() => create.mutate()} disabled={create.isPending || !submissionId || !round.trim()} className="w-full">
            Schedule Interview
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Interviews() {
  const [, navigate] = useLocation();
  const [statusFilter, setStatusFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [scheduling, setScheduling] = useState(false);

  const { data: interviews, isLoading: interviewsLoading } = useQuery({ queryKey: ["interviews"], queryFn: trackerApi.interviews });
  const { data: submissions, isLoading: submissionsLoading } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions });

  const submissionMap = useMemo(() => {
    const m = new Map<number, Submission>();
    (submissions ?? []).forEach((s) => m.set(s.id, s));
    return m;
  }, [submissions]);

  const isLoading = interviewsLoading || submissionsLoading;

  const rows = (interviews ?? [])
    .filter((iv) => statusFilter === "All" || iv.status === statusFilter)
    .map((iv) => ({ iv, submission: submissionMap.get(iv.submission_id) }))
    .filter(({ submission }) => !search.trim() || (submission?.candidate_name ?? "").toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => {
      const at = a.iv.scheduled_at ? new Date(a.iv.scheduled_at).getTime() : Infinity;
      const bt = b.iv.scheduled_at ? new Date(b.iv.scheduled_at).getTime() : Infinity;
      return at - bt;
    });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Interviews</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage interview schedules and feedback.</p>
        </div>
        <Button onClick={() => setScheduling(true)} disabled={!submissions || submissions.length === 0}>
          <Plus className="size-4" /> Schedule Interview
        </Button>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4 flex-wrap space-y-0">
          <CardTitle className="font-display text-base">Upcoming &amp; Recent</CardTitle>
          <div className="flex items-center gap-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Search interviews…" className="w-64 shrink-0" />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40 shrink-0"><SelectValue /></SelectTrigger>
              <SelectContent>{STATUS_FILTERS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No interviews found{statusFilter !== "All" ? ` with status "${statusFilter}"` : ""}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Candidate</TableHead>
                    <TableHead>Position</TableHead>
                    <TableHead>Round</TableHead>
                    <TableHead>Scheduled</TableHead>
                    <TableHead>Interviewer(s)</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ iv, submission }) => (
                    <TableRow
                      key={iv.id}
                      className="cursor-pointer"
                      onClick={() => submission && navigate(`/submissions/${submission.id}`)}
                    >
                      <TableCell className="font-medium whitespace-nowrap">{submission?.candidate_name ?? `#${iv.submission_id}`}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{submission?.position?.position ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3.5 text-gold" /> {iv.round}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{iv.scheduled_at ? new Date(iv.scheduled_at).toLocaleString() : "No date set"}</TableCell>
                      <TableCell className="text-muted-foreground">{iv.interviewers || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_TONE[iv.status] ?? "secondary"}>{iv.status}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {scheduling && submissions && (
        <ScheduleInterviewDialog submissions={submissions} onClose={() => setScheduling(false)} />
      )}
    </div>
  );
}
