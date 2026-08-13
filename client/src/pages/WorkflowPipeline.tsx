import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ClipboardList, FileText, ListChecks, XCircle } from "lucide-react";
import { Link } from "wouter";
import { api } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";

export default function WorkflowPipeline() {
  const { data: stats } = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 5000 });

  const pipeline = [
    {
      href: "/positions",
      label: "Positions",
      icon: ClipboardList,
      count: stats?.totalPositions ?? 0,
      status: "open requirements",
    },
    {
      href: "/candidates",
      label: "Candidates",
      icon: ListChecks,
      count: stats?.totalSubmissions ?? 0,
      status: "candidates in pipeline",
    },
    {
      href: "/shortlisted",
      label: "Shortlisted",
      icon: CheckCircle2,
      count: (stats?.shortlisted ?? 0) + (stats?.shortlistedSubmissions ?? 0),
      status: "AI-recommended",
      tone: "success" as const,
    },
    {
      href: "/rejected",
      label: "Rejected",
      icon: XCircle,
      count: (stats?.rejected ?? 0) + (stats?.rejectedSubmissions ?? 0),
      status: "not a fit",
      tone: "destructive" as const,
    },
    {
      href: "/summary",
      label: "Summary",
      icon: FileText,
      count: (stats?.totalCandidates ?? 0) + (stats?.totalSubmissions ?? 0),
      status: "all outcomes",
    },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Workflow Pipeline</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {pipeline.map(({ href, label, icon: Icon, count, status, tone }) => (
              <Link
                key={href}
                href={href}
                className="group flex items-center gap-3 rounded-lg border border-border/70 px-4 py-3.5 transition-colors hover:border-primary/50 hover:bg-accent/40"
              >
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full ${
                    tone === "success" ? "bg-success/10" : tone === "destructive" ? "bg-destructive/10" : "bg-primary/10"
                  }`}
                >
                  <Icon
                    className={`size-4 ${
                      tone === "success" ? "text-success" : tone === "destructive" ? "text-destructive" : "text-primary"
                    }`}
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm truncate">{label}</span>
                    {count !== null && (
                      <span className="font-display font-bold tabular-nums text-sm">{count}</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">{status}</p>
                </div>
                <ArrowRight className="size-4 text-muted-foreground/40 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
