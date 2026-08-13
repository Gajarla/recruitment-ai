import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, type Candidate } from "@/lib/api";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { ProcessingBadge } from "@/components/ProcessingBadge";
import { SearchInput } from "@/components/SearchInput";
import { CandidateDetailDialog } from "@/components/CandidateDetailDialog";
import { SubmissionDialog } from "@/components/SubmissionDialog";
import { SortableHead } from "@/components/SortableHead";
import { PaginationBar } from "@/components/PaginationBar";
import { ExportCsvButton } from "@/components/ExportCsvButton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSort } from "@/hooks/useSort";
import { usePagination } from "@/hooks/usePagination";

type SortKey = "name" | "email" | "status" | "bestScore" | "matchCount";

type SummaryRow = {
  id: string;
  source: "resume" | "tracker";
  name: string;
  email: string | null;
  status: string;
  statusTone: "outline" | "success" | "destructive" | "pending" | "processing";
  bestScore: number | null;
  matchCount: number;
  candidateId: number | null;
  submission: Submission | null;
  /** Only tracker rows are tied to a formal Position — resume-matched candidates aren't linked to
   * one specific role here, so they're null and simply don't appear once a Position is selected. */
  position: string | null;
};

export default function Summary() {
  const [search, setSearch] = useState("");
  const [openCandidateId, setOpenCandidateId] = useState<number | null>(null);
  const [openSubmission, setOpenSubmission] = useState<Submission | null>(null);

  const { data: candidates, isLoading } = useQuery({
    queryKey: ["candidates"],
    queryFn: api.candidates,
    refetchInterval: 5000,
  });
  const { data: rejected } = useQuery({ queryKey: ["rejected"], queryFn: api.rejected, refetchInterval: 5000 });
  const { data: submissions, isLoading: submissionsLoading } = useQuery({
    queryKey: ["submissions"],
    queryFn: trackerApi.submissions,
    refetchInterval: 5000,
  });
  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  const [positionFilter, setPositionFilter] = useState("all");

  const unmatchedByCandidate = new Map((rejected?.unmatched ?? []).map((u) => [u.candidate_id, u]));

  function candidateStatus(c: Candidate): { status: string; tone: SummaryRow["statusTone"] } {
    if (unmatchedByCandidate.has(c.id)) return { status: "No match found", tone: "outline" };
    if (c.pendingCount) return { status: "Matching…", tone: "processing" };
    if ((c.matchCount ?? 0) === 0) return { status: "Pending", tone: "pending" };
    return c.fullyRejected ? { status: "Rejected", tone: "destructive" } : { status: "Matched", tone: "success" };
  }

  function submissionStatus(s: Submission): { status: string; tone: SummaryRow["statusTone"] } {
    if (!s.position_id) return { status: "No position", tone: "outline" };
    if (s.ai_score == null) return { status: "Pending", tone: "pending" };
    return s.ai_above_threshold ? { status: "Shortlisted", tone: "success" } : { status: "Rejected", tone: "destructive" };
  }

  const rows = useMemo<SummaryRow[]>(() => {
    const resumeRows: SummaryRow[] = (candidates ?? []).map((c) => {
      const { status, tone } = candidateStatus(c);
      return {
        id: `resume-${c.id}`,
        source: "resume",
        name: c.name || c.file_name,
        email: c.email,
        status,
        statusTone: tone,
        bestScore: c.bestScore ?? null,
        matchCount: c.matchCount ?? 0,
        candidateId: c.id,
        submission: null,
        position: null,
      };
    });
    const trackerRows: SummaryRow[] = (submissions ?? []).map((s) => {
      const { status, tone } = submissionStatus(s);
      return {
        id: `tracker-${s.id}`,
        source: "tracker",
        name: s.candidate_name,
        email: s.email,
        status,
        statusTone: tone,
        bestScore: s.ai_score,
        matchCount: s.ai_score != null ? 1 : 0,
        candidateId: null,
        submission: s,
        position: s.position?.position ?? null,
      };
    });
    return [...resumeRows, ...trackerRows];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, submissions, rejected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (positionFilter !== "all" && r.position !== positionFilter) return false;
      if (q && !r.name.toLowerCase().includes(q) && !(r.email || "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, search, positionFilter]);

  const { sorted, sortKey, sortDir, toggleSort } = useSort<SummaryRow, SortKey>(filtered, {
    name: (r) => r.name,
    email: (r) => r.email || "",
    status: (r) => r.status,
    bestScore: (r) => r.bestScore ?? -1,
    matchCount: (r) => r.matchCount,
  });
  const { page, setPage, pageCount, pageItems, totalItems, startIndex, pageSize } = usePagination(sorted, 10);

  const isLoadingAny = isLoading || submissionsLoading;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold tracking-tight shrink-0">Summary</h1>
        <div className="flex items-center gap-3 shrink-0">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by candidate or email…" className="w-64 shrink-0" />
          <Select value={positionFilter} onValueChange={setPositionFilter}>
            <SelectTrigger className="w-48 shrink-0">
              <SelectValue placeholder="All positions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All positions</SelectItem>
              {(positions ?? []).map((p) => (
                <SelectItem key={p.id} value={p.position}>
                  {p.position}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {rows.length > 0 && (
            <ExportCsvButton
              filename="summary"
              headers={["S.No", "Candidate", "Email", "Status", "Best Score", "# Matches", "Source"]}
              rows={sorted.map((r, i) => ({
                "S.No": i + 1,
                Candidate: r.name,
                Email: r.email || "",
                Status: r.status,
                "Best Score": r.bestScore ?? "",
                "# Matches": r.matchCount,
                Source: r.source === "resume" ? "Resume Match" : "Submission",
              }))}
            />
          )}
        </div>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-3">
          {isLoadingAny ? (
            <Skeleton className="h-40 w-full" />
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No candidates yet.</p>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">No candidates match "{search}".</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">S.No</TableHead>
                    <SortableHead label="Candidate" sortKey="name" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <SortableHead label="Email" sortKey="email" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <SortableHead label="Status" sortKey="status" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <SortableHead label="Best Score" sortKey="bestScore" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <TableHead>Source</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((r, i) => (
                    <TableRow
                      key={r.id}
                      onClick={() => (r.source === "resume" ? setOpenCandidateId(r.candidateId) : setOpenSubmission(r.submission))}
                      className="cursor-pointer"
                    >
                      <TableCell className="text-muted-foreground tabular-nums">{startIndex + i + 1}</TableCell>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-muted-foreground">{r.email || "—"}</TableCell>
                      <TableCell>
                        {r.statusTone === "processing" ? (
                          <ProcessingBadge count={1} label={r.status} />
                        ) : r.statusTone === "pending" ? (
                          <span className="text-muted-foreground text-sm">{r.status}</span>
                        ) : (
                          <Badge variant={r.statusTone}>{r.status}</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {r.bestScore != null ? `${r.bestScore}%` : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {r.source === "resume" ? "Resume Match" : "Submission"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationBar page={page} pageCount={pageCount} totalItems={totalItems} startIndex={startIndex} pageSize={pageSize} onPageChange={setPage} />
            </>
          )}
        </CardContent>
      </Card>

      <CandidateDetailDialog candidateId={openCandidateId} onClose={() => setOpenCandidateId(null)} />
      {openSubmission && <SubmissionDialog submission={openSubmission} isNew={false} onClose={() => setOpenSubmission(null)} />}
    </div>
  );
}
