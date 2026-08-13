import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trackerApi } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

const FIELDS = [
  { key: "mandatorySkillsWeight", label: "Mandatory Skills Match", dbKey: "mandatory_skills_weight" },
  { key: "preferredSkillsWeight", label: "Preferred Skills Match", dbKey: "preferred_skills_weight" },
  { key: "experienceEducationWeight", label: "Experience & Education", dbKey: "experience_education_weight" },
  { key: "domainExpertiseWeight", label: "Domain Expertise", dbKey: "domain_expertise_weight" },
] as const;

/** A plain <input type="range"> styled to match the reference's gold-filled-track slider — no new
 *  dependency needed for a single-thumb 0-100 slider. */
function WeightSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <input
      type="range"
      min={0}
      max={100}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-muted accent-gold"
      style={{
        background: `linear-gradient(to right, var(--gold) ${value}%, var(--muted) ${value}%)`,
      }}
    />
  );
}

export default function ScoringModels() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({ queryKey: ["scoring-config"], queryFn: trackerApi.scoringConfig });
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [threshold, setThreshold] = useState("");

  useEffect(() => {
    if (config) {
      setWeights({
        mandatorySkillsWeight: config.mandatory_skills_weight,
        preferredSkillsWeight: config.preferred_skills_weight,
        experienceEducationWeight: config.experience_education_weight,
        domainExpertiseWeight: config.domain_expertise_weight,
      });
      setThreshold(String(config.global_threshold));
    }
  }, [config]);

  const total = FIELDS.reduce((sum, f) => sum + (weights[f.key] ?? 0), 0);

  const save = useMutation({
    mutationFn: () =>
      trackerApi.updateScoringConfig({
        mandatorySkillsWeight: weights.mandatorySkillsWeight ?? 0,
        preferredSkillsWeight: weights.preferredSkillsWeight ?? 0,
        experienceEducationWeight: weights.experienceEducationWeight ?? 0,
        domainExpertiseWeight: weights.domainExpertiseWeight ?? 0,
        globalThreshold: Number(threshold) || 75,
      }),
    onSuccess: () => {
      toast.success("Scoring configuration saved — takes effect on the next AI match, no restart needed");
      queryClient.invalidateQueries({ queryKey: ["scoring-config"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Scoring Models</h1>
        <p className="text-sm text-muted-foreground mt-1">Configure global AI scoring weights and thresholds.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <Card className="lg:col-span-2">
            <CardContent className="pt-6 space-y-6">
              <div>
                <p className="font-display text-base font-semibold">Active Model Configuration</p>
                <p className="text-sm text-muted-foreground mt-0.5">Adjust the weights for components. Must total 100%.</p>
              </div>

              {FIELDS.map((f) => (
                <div key={f.key}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-medium">{f.label}</span>
                    <span className="text-sm font-bold text-gold">{weights[f.key] ?? 0}%</span>
                  </div>
                  <WeightSlider value={weights[f.key] ?? 0} onChange={(v) => setWeights({ ...weights, [f.key]: v })} />
                </div>
              ))}

              <div className={`flex items-center justify-between rounded-lg px-4 py-3 ${total === 100 ? "bg-success/10" : "bg-destructive/10"}`}>
                <span className="text-sm font-medium">Total Weight</span>
                <span className={`text-lg font-bold ${total === 100 ? "text-success" : "text-destructive"}`}>{total}%</span>
              </div>

              <Button onClick={() => save.mutate()} disabled={save.isPending || total !== 100}>
                Save Configuration
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader><CardTitle className="font-display text-base">Global Threshold</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-center font-display text-4xl font-bold text-gold py-2">{threshold || config?.global_threshold}%</p>
                <p className="text-xs text-muted-foreground text-center">Default auto-selection threshold across all standard JDs.</p>
                <Input type="number" min={0} max={100} value={threshold} onChange={(e) => setThreshold(e.target.value)} className="text-center" />
                <Button variant="outline" className="w-full" onClick={() => save.mutate()} disabled={save.isPending}>
                  Change Global Threshold
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="font-display text-base">Model History</CardTitle></CardHeader>
              <CardContent>
                <div className="flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium">Current Configuration</p>
                    <p className="text-xs text-muted-foreground">
                      {config?.updated_at ? `Updated ${new Date(config.updated_at).toLocaleString()}` : "Not yet edited"}
                    </p>
                  </div>
                  <Badge variant="success">Active</Badge>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
