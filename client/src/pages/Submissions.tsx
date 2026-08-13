import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchInput } from "@/components/SearchInput";
import { SortableHead } from "@/components/SortableHead";
import { PaginationBar } from "@/components/PaginationBar";
import { ExportCsvButton } from "@/components/ExportCsvButton";
import { useSort } from "@/hooks/useSort";
import { usePagination } from "@/hooks/usePagination";

type SortKey = "candidate" | "position" | "customerRate" | "followUp" | "status" | "updatedAt";

// A candidate hasn't been "submitted" in the formal sense until they clear internal screening —
// mirrors the server's INTERNAL_ONLY_STATUSES (tracker-routes.ts) so this list only ever shows
// profiles that have actually gone out to a customer/hiring manager, matching the reference
// portal's narrower "Submissions" screen (distinct from the full "All Candidates" pool).
const INTERNAL_ONLY_STATUSES = new Set(["New", "Internal Screening", "Ready to Submit"]);

const FOLLOW_UP_TONE: Record<string, "destructive" | "gold" | "success" | "secondary" | "outline"> = {
  Overdue: "destructive",
  "Due Today": "gold",
  "Due Soon": "gold",
  "On Track": "success",
  "No Date": "outline",
  Closed: "secondary",
};

export default function Submissions() {
  const [, navigate] = useLocation();
  const [search, setSearch] = useState("");

  const { data: submissions, isLoading } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions, refetchInterval: 10000 });

  const active = useMemo(() => (submissions ?? []).filter((s) => !INTERNAL_ONLY_STATUSES.has(s.status)), [submissions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return active;
    return active.filter((s) => s.candidate_name.toLowerCase().includes(q) || (s.email || "").toLowerCase().includes(q));
  }, [active, search]);

  const { sorted, sortKey, sortDir, toggleSort } = useSort<Submission, SortKey>(filtered, {
    candidate: (s) => s.candidate_name,
    position: (s) => s.position?.position || "",
    customerRate: (s) => s.customer_rate_hr ?? -1,
    followUp: (s) => s.follow_up_health,
    status: (s) => s.status,
    updatedAt: (s) => s.updated_at,
  });

  const { page, setPage, pageCount, pageItems, totalItems, startIndex, pageSize } = usePagination(sorted, 10);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Submissions</h1>
        <p className="text-sm text-muted-foreground mt-1">Track profiles submitted to customers or internal hiring managers.</p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search submissions…" className="w-72 shrink-0" />
        <ExportCsvButton
          filename="active-submissions"
          headers={["S.No", "Code", "Candidate", "Position", "Customer Rate", "Follow Up", "Status"]}
          rows={sorted.map((s, i) => ({
            "S.No": i + 1,
            Code: s.submission_code,
            Candidate: s.candidate_name,
            Position: s.position?.position || "",
            "Customer Rate": s.customer_rate_hr ?? "",
            "Follow Up": s.follow_up_date || s.follow_up_health,
            Status: s.status,
          }))}
        />
      </div>

      <Card>
        <CardContent className="pt-6">
          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : active.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No active submissions found. A candidate appears here once they clear internal screening and are
              submitted to a customer or hiring manager.
            </p>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">No submissions match your search.</p>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortableHead label="Code" sortKey="candidate" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                      <SortableHead label="Candidate & Position" sortKey="position" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                      <SortableHead label="Customer Rate" sortKey="customerRate" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                      <SortableHead label="Follow Up" sortKey="followUp" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                      <SortableHead label="Status" sortKey="status" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageItems.map((s) => (
                      <TableRow key={s.id} onClick={() => navigate(`/submissions/${s.id}`)} className="cursor-pointer">
                        <TableCell className="font-medium whitespace-nowrap">{s.submission_code}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <p className="font-medium text-gold">{s.candidate_name}</p>
                          <p className="text-xs text-muted-foreground">{s.position?.position || "—"}</p>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {s.customer_rate_hr != null ? `${s.customer_rate_hr} ${s.currency}/hr` : "—"}
                        </TableCell>
                        <TableCell>
                          {s.follow_up_date ? (
                            <span className="text-sm">{s.follow_up_date}</span>
                          ) : (
                            <Badge variant={FOLLOW_UP_TONE[s.follow_up_health] ?? "secondary"}>{s.follow_up_health}</Badge>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{s.status}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <PaginationBar page={page} pageCount={pageCount} totalItems={totalItems} startIndex={startIndex} pageSize={pageSize} onPageChange={setPage} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
