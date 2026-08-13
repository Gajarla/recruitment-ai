import { useQuery } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { Link } from "wouter";
import { trackerApi } from "@/lib/tracker-api";
import { CandidateDatabaseTable } from "@/components/CandidateDatabaseTable";
import { Button } from "@/components/ui/button";
import { ExportCsvButton } from "@/components/ExportCsvButton";

export default function AllCandidates() {
  const { data: submissions, isLoading } = useQuery({ queryKey: ["submissions"], queryFn: trackerApi.submissions, refetchInterval: 10000 });

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">All Candidates</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage the candidate pool and review screening results.</p>
        </div>
        <div className="flex items-center gap-2">
          <ExportCsvButton
            filename="all-candidates"
            headers={["Candidate Name", "Email", "Position", "Region", "Experience", "Score", "Status"]}
            rows={(submissions ?? []).map((s) => ({
              "Candidate Name": s.candidate_name,
              Email: s.email || "",
              Position: s.position?.position || "",
              Region: s.candidate_region,
              Experience: s.total_experience || "",
              Score: s.ai_score ?? "",
              Status: s.status,
            }))}
          />
          <Button asChild>
            <Link href="/candidates/upload">
              <Upload className="size-4" /> Upload Profiles
            </Link>
          </Button>
        </div>
      </div>

      <CandidateDatabaseTable submissions={submissions} isLoading={isLoading} />
    </div>
  );
}
