import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { trackerApi } from "@/lib/tracker-api";
import { isScoredSubmission, matchToMatchLike, submissionToMatchLike, type MatchLike } from "@/lib/matchLike";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchInput } from "@/components/SearchInput";
import { MatchLikeDetailDialog } from "@/components/MatchLikeDetailDialog";
import { MatchTableView, matchTableCsvRows } from "@/components/MatchTable";
import { ScoreRangeFilter } from "@/components/ScoreRangeFilter";
import { ExportCsvButton } from "@/components/ExportCsvButton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMatchTable } from "@/hooks/useMatchTable";

export function MatchList({ status, emptyHint }: { status: "shortlisted" | "rejected"; emptyHint: string }) {
  const [search, setSearch] = useState("");
  const [positionFilter, setPositionFilter] = useState("all");
  const [openMatch, setOpenMatch] = useState<MatchLike | null>(null);
  const { data: matches, isLoading: matchesLoading } = useQuery({
    queryKey: ["matches", status],
    queryFn: () => api.matches({ status }),
    refetchInterval: 5000,
  });
  const { data: submissions, isLoading: submissionsLoading } = useQuery({
    queryKey: ["submissions"],
    queryFn: trackerApi.submissions,
    refetchInterval: 5000,
  });
  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });

  const combined = useMemo<MatchLike[]>(() => {
    const aboveThreshold = status === "shortlisted";
    const resumeMatches = (matches ?? []).map(matchToMatchLike);
    const trackerMatches = (submissions ?? [])
      .filter((s) => isScoredSubmission(s) && !!s.ai_above_threshold === aboveThreshold)
      .map(submissionToMatchLike);
    return [...resumeMatches, ...trackerMatches];
  }, [matches, submissions, status]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combined.filter((m) => {
      if (positionFilter !== "all" && m.jobTitle !== positionFilter) return false;
      if (q && !m.candidateName.toLowerCase().includes(q) && !m.jobTitle.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [combined, search, positionFilter]);

  const table = useMatchTable(filtered, true);
  const isLoading = matchesLoading || submissionsLoading;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by candidate or job/position…" />
          <Select value={positionFilter} onValueChange={setPositionFilter}>
            <SelectTrigger className="w-48">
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
        </div>
        <div className="flex items-center gap-3">
          <ScoreRangeFilter value={table.minScore} onChange={table.setMinScore} />
          <ExportCsvButton
            filename={status}
            headers={["S.No", "Candidate", "Email", "Job / Position", "Score", "Status", "Source", "Reasoning"]}
            rows={matchTableCsvRows(table.sorted)}
          />
        </div>
      </div>
      <Card>
        <CardContent className="pt-6">
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : combined.length === 0 ? (
            <p className="text-sm text-muted-foreground">{emptyHint}</p>
          ) : (
            <MatchTableView
              state={table}
              variant={status}
              onRowClick={setOpenMatch}
              emptyHint={`No matches found for "${search}".`}
            />
          )}
        </CardContent>
      </Card>
      <MatchLikeDetailDialog match={openMatch} onClose={() => setOpenMatch(null)} />
    </div>
  );
}
