import { useMemo, useState } from "react";
import type { MatchLike } from "@/lib/matchLike";
import { useSort } from "@/hooks/useSort";
import { usePagination } from "@/hooks/usePagination";

type SortKey = "candidate" | "job" | "score";

/** All state a match table needs — score filter, sort, pagination — kept separate from rendering so the toolbar (filter/export) can live outside the table's card. */
export function useMatchTable(matches: MatchLike[], enableScoreFilter: boolean) {
  const [minScore, setMinScore] = useState(0);

  const scoreFiltered = useMemo(
    () => (enableScoreFilter && minScore > 0 ? matches.filter((m) => m.score >= minScore) : matches),
    [matches, minScore, enableScoreFilter]
  );

  const { sorted, sortKey, sortDir, toggleSort } = useSort<MatchLike, SortKey>(scoreFiltered, {
    candidate: (m) => m.candidateName,
    job: (m) => m.jobTitle,
    score: (m) => m.score,
  });

  const pagination = usePagination(sorted, 10);

  return { minScore, setMinScore, sorted, sortKey, sortDir, toggleSort, ...pagination };
}

export type MatchTableState = ReturnType<typeof useMatchTable>;
