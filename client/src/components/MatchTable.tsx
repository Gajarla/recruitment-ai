import type { MatchLike } from "@/lib/matchLike";
import { truncateText } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableHead } from "@/components/SortableHead";
import { PaginationBar } from "@/components/PaginationBar";
import type { MatchTableState } from "@/hooks/useMatchTable";

const SOURCE_LABEL: Record<MatchLike["source"], string> = {
  resume: "Resume Match",
  tracker: "Submission",
};

/** Pure table + pagination rendering. Filter/export controls live outside, driven by the same state object. */
export function MatchTableView({
  state,
  variant,
  onRowClick,
  emptyHint,
}: {
  state: MatchTableState;
  variant: "shortlisted" | "rejected";
  onRowClick: (match: MatchLike) => void;
  emptyHint: string;
}) {
  const { sorted, sortKey, sortDir, toggleSort, page, setPage, pageCount, pageItems, totalItems, startIndex, pageSize, minScore } = state;

  if (sorted.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {totalItems === 0 && minScore > 0 ? `No matches at or above ${minScore}%.` : emptyHint}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12">S.No</TableHead>
            <SortableHead label="Candidate" sortKey="candidate" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
            <SortableHead label="Job / Position" sortKey="job" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
            <SortableHead label="Score" sortKey="score" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
            <TableHead>Source</TableHead>
            <TableHead>Reasoning</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageItems.map((m, i) => (
            <TableRow key={m.id} onClick={() => onRowClick(m)} className="cursor-pointer">
              <TableCell className="text-muted-foreground tabular-nums">{startIndex + i + 1}</TableCell>
              <TableCell className="font-medium whitespace-nowrap">{m.candidateName}</TableCell>
              <TableCell className="whitespace-nowrap">{m.jobTitle}</TableCell>
              <TableCell>
                <Badge variant={variant === "shortlisted" ? "success" : "destructive"}>{m.score}%</Badge>
              </TableCell>
              <TableCell>
                <Badge variant="outline" className="text-muted-foreground border-border whitespace-nowrap">
                  {SOURCE_LABEL[m.source]}
                </Badge>
              </TableCell>
              <TableCell className="text-muted-foreground max-w-md">{truncateText(m.reasoning)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <PaginationBar
        page={page}
        pageCount={pageCount}
        totalItems={totalItems}
        startIndex={startIndex}
        pageSize={pageSize}
        onPageChange={setPage}
      />
    </div>
  );
}

/** CSV rows for a match table's current (filtered + sorted) view. */
export function matchTableCsvRows(sorted: MatchLike[]) {
  return sorted.map((m, i) => ({
    "S.No": i + 1,
    Candidate: m.candidateName,
    Email: m.candidateEmail || "",
    "Job / Position": m.jobTitle,
    Score: m.score,
    Status: m.aboveThreshold ? "shortlisted" : "rejected",
    Source: SOURCE_LABEL[m.source],
    Reasoning: m.reasoning || "",
  }));
}
