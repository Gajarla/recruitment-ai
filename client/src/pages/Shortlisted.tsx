import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { trackerApi } from "@/lib/tracker-api";
import { CandidateDatabaseTable } from "@/components/CandidateDatabaseTable";

export default function Shortlisted() {
  const { data: submissions, isLoading } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions, refetchInterval: 10000 });

  const selected = useMemo(() => (submissions ?? []).filter((s) => s.ai_score != null && s.ai_above_threshold), [submissions]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Selected Candidates</h1>
        <p className="text-sm text-muted-foreground mt-1">Candidates who passed preliminary screening automatically or manually.</p>
      </div>
      <CandidateDatabaseTable submissions={selected} isLoading={isLoading} />
    </div>
  );
}
