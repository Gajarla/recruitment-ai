import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Users2 } from "lucide-react";
import { useLocation } from "wouter";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PaginationBar } from "@/components/PaginationBar";
import { usePagination } from "@/hooks/usePagination";

/** The AI's preliminary screening verdict — distinct from the workflow `status` field (New,
 *  Submitted to Customer, Interview 1 Complete, ...). Mirrors the reference portal's "Screening
 *  Bucket" column exactly: driven purely by ai_score/ai_above_threshold, not the workflow status. */
export function screeningBucket(s: Submission): { label: string; tone: "selected" | "rejected" } | null {
  if (s.ai_score == null) return null;
  return s.ai_above_threshold ? { label: "Selected – Preliminary", tone: "selected" } : { label: "Rejected – Preliminary", tone: "rejected" };
}

function ScoreBadge({ score }: { score: number }) {
  const cls = score >= 75 ? "bg-success text-white" : score >= 60 ? "bg-gold text-gold-foreground" : "bg-destructive text-white";
  return <span className={`inline-flex items-center justify-center size-7 rounded-full text-xs font-bold ${cls}`}>{score}</span>;
}

export function BucketPill({ bucket }: { bucket: { label: string; tone: "selected" | "rejected" } }) {
  const cls = bucket.tone === "selected" ? "bg-success text-white" : "bg-destructive text-white";
  return <span className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${cls}`}>{bucket.label}</span>;
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-blue-50 text-blue-700 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap">
      {status}
    </span>
  );
}

/**
 * The reference portal's single shared "Candidate Database" table — reused as-is by All
 * Candidates, Selected, and Rejected, which differ only in which pre-filtered slice of
 * `submissions` they pass in. Search + Position/Region/Status filters are self-contained here so
 * every page gets the exact same filtering behavior without re-implementing it three times.
 */
export function CandidateDatabaseTable({ submissions, isLoading }: { submissions: Submission[] | undefined; isLoading: boolean }) {
  const [, navigate] = useLocation();
  const [search, setSearch] = useState("");
  const [positionFilter, setPositionFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (submissions ?? []).filter((s) => {
      if (q && !s.candidate_name.toLowerCase().includes(q) && !(s.email || "").toLowerCase().includes(q)) return false;
      if (positionFilter !== "all" && String(s.position_id) !== positionFilter) return false;
      if (regionFilter !== "all" && s.candidate_region !== regionFilter) return false;
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      return true;
    });
  }, [submissions, search, positionFilter, regionFilter, statusFilter]);

  const { page, setPage, pageCount, pageItems, totalItems, startIndex, pageSize } = usePagination(filtered, 10);

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-display text-base font-semibold flex items-center gap-2">
            <Users2 className="size-4 text-muted-foreground" /> Candidate Database
            <span className="text-muted-foreground font-normal">({filtered.length})</span>
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-56">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by candidate name…" className="pl-8" />
          </div>
          <Select value={positionFilter} onValueChange={setPositionFilter}>
            <SelectTrigger className="w-44"><SelectValue placeholder="All Positions" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Positions</SelectItem>
              {(positions ?? []).map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.position}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={regionFilter} onValueChange={setRegionFilter}>
            <SelectTrigger className="w-40"><SelectValue placeholder="All Regions" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Regions</SelectItem>
              {(lists?.region ?? []).map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-44"><SelectValue placeholder="All Statuses" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              {(lists?.candidate_status ?? []).map((s) => <SelectItem key={s.id} value={s.value}>{s.value}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : !submissions || submissions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No candidates found.</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No candidates match the current filters.</p>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Candidate Name</TableHead>
                    <TableHead>Position</TableHead>
                    <TableHead>Region</TableHead>
                    <TableHead>Experience</TableHead>
                    <TableHead>Screening Bucket</TableHead>
                    <TableHead>Score</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((s) => {
                    const bucket = screeningBucket(s);
                    return (
                      <TableRow key={s.id} onClick={() => navigate(`/submissions/${s.id}`)} className="cursor-pointer">
                        <TableCell className="whitespace-nowrap">
                          <p className="font-medium text-gold">{s.candidate_name}</p>
                          <p className="text-xs text-muted-foreground">{s.email || "No contact info"}</p>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {s.position ? (
                            <>
                              <p className="text-xs font-medium text-gold">{s.position.position_code}</p>
                              <p className="text-sm">{s.position.position}</p>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Unassigned</span>
                          )}
                        </TableCell>
                        <TableCell>{s.candidate_region}</TableCell>
                        <TableCell className="text-muted-foreground whitespace-nowrap">{s.total_experience || "—"}</TableCell>
                        <TableCell>{bucket ? <BucketPill bucket={bucket} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell>{s.ai_score != null ? <ScoreBadge score={s.ai_score} /> : <span className="text-muted-foreground">-</span>}</TableCell>
                        <TableCell><StatusPill status={s.status} /></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <PaginationBar page={page} pageCount={pageCount} totalItems={totalItems} startIndex={startIndex} pageSize={pageSize} onPageChange={setPage} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
