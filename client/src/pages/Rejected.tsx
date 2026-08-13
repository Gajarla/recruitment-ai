import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { trackerApi } from "@/lib/tracker-api";
import { CandidateDatabaseTable } from "@/components/CandidateDatabaseTable";

export default function Rejected() {
  const { data: submissions, isLoading } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions, refetchInterval: 10000 });

  const rejected = useMemo(() => (submissions ?? []).filter((s) => s.ai_score != null && !s.ai_above_threshold), [submissions]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Rejected Candidates</h1>
        <p className="text-sm text-muted-foreground mt-1">Candidates who failed screening criteria.</p>
      </div>
      <CandidateDatabaseTable submissions={rejected} isLoading={isLoading} />
    </div>
  );
}
