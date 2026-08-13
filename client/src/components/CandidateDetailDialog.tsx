import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Trash2, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, type Match } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { isHrOrAdmin } from "@/lib/auth-api";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ProcessingBadge } from "@/components/ProcessingBadge";
import { NotesSection } from "@/components/NotesSection";
import { SubmissionDialog } from "@/components/SubmissionDialog";

export function CandidateDetailDialog({ candidateId, onClose }: { candidateId: number | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isHr = isHrOrAdmin(user?.role);
  const [promotingMatch, setPromotingMatch] = useState<Match | null>(null);
  const { data } = useQuery({
    queryKey: ["candidates", candidateId],
    queryFn: () => api.candidate(candidateId!),
    enabled: candidateId !== null,
    refetchInterval: 5000,
  });

  const [profile, setProfile] = useState({ name: "", email: "", phone: "" });

  useEffect(() => {
    if (data?.candidate) {
      setProfile({ name: data.candidate.name || "", email: data.candidate.email || "", phone: data.candidate.phone || "" });
    }
  }, [data?.candidate.id]);

  const saveProfile = useMutation({
    mutationFn: () => api.updateCandidate(candidateId!, profile),
    onSuccess: () => {
      toast.success("Profile updated");
      queryClient.invalidateQueries({ queryKey: ["candidates"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const removeCandidate = useMutation({
    mutationFn: () => api.deleteCandidate(candidateId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["candidates"] });
      queryClient.invalidateQueries({ queryKey: ["matches"] });
      queryClient.invalidateQueries({ queryKey: ["rejected"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      toast.success("Candidate deleted");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open={candidateId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            {data?.candidate.name || data?.candidate.file_name}
            {!!data?.pendingCount && <ProcessingBadge count={data.pendingCount} />}
          </DialogTitle>
        </DialogHeader>

        {data && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className="mb-1.5">Name</Label>
                <Input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Email</Label>
                <Input value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Phone</Label>
                <Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Button size="sm" onClick={() => saveProfile.mutate()} disabled={saveProfile.isPending}>
                Save profile
              </Button>
              {isHr && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() =>
                    window.confirm("Delete this candidate and all their matches/files? This cannot be undone.") &&
                    removeCandidate.mutate()
                  }
                  disabled={removeCandidate.isPending}
                >
                  <Trash2 className="size-3.5" /> Delete candidate
                </Button>
              )}
            </div>

            <Separator />

            <div>
              <h3 className="font-display font-semibold mb-2">Job Matches</h3>

              {data.unmatchedSummary ? (
                // Didn't clear the threshold for any job on file — one consolidated reason,
                // not one rejection repeated per role.
                <div className="rounded-lg border border-border/70 bg-muted/40 p-4">
                  <div className="flex items-center gap-2 mb-1.5">
                    <AlertCircle className="size-4 text-muted-foreground" />
                    <span className="font-medium text-sm">
                      No match found across {data.unmatchedSummary.job_count} role
                      {data.unmatchedSummary.job_count === 1 ? "" : "s"} evaluated
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">AI reasoning: </span>
                    {data.unmatchedSummary.reasoning}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {data.matches.length === 0 && <p className="text-sm text-muted-foreground">No matches yet.</p>}
                  {data.matches.map((m) => (
                    <div key={m.id} className="border border-border/70 rounded-lg p-3.5">
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{m.job?.title}</div>
                        <Badge variant={m.above_threshold ? "success" : "destructive"}>{m.score}%</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground mt-1.5">
                        <span className="font-medium text-foreground">AI reasoning: </span>
                        {m.reasoning}
                      </p>
                      {m.above_threshold ? (
                        <Button size="sm" variant="outline" className="mt-2" onClick={() => setPromotingMatch(m)}>
                          <UserPlus className="size-3.5" /> Promote to Submission
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <Separator />

            <NotesSection candidateId={candidateId!} />
          </div>
        )}
      </DialogContent>

      {promotingMatch && (
        <SubmissionDialog isNew prefillMatchId={promotingMatch.id} onClose={() => setPromotingMatch(null)} />
      )}
    </Dialog>
  );
}
