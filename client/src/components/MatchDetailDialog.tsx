import { UserPlus } from "lucide-react";
import { useState } from "react";
import type { Match } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { NotesSection } from "@/components/NotesSection";
import { SubmissionDialog } from "@/components/SubmissionDialog";

export function MatchDetailDialog({ match, onClose }: { match: Match | null; onClose: () => void }) {
  const [promoting, setPromoting] = useState(false);

  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center justify-between gap-3 pr-6">
            <span>{match?.candidate?.name || match?.candidate?.file_name}</span>
            {match && <Badge variant={match.above_threshold ? "success" : "destructive"}>{match.score}%</Badge>}
          </DialogTitle>
        </DialogHeader>

        {match && (
          <div className="space-y-6">
            <div>
              <p className="text-eyebrow mb-1">Job Description</p>
              <p className="font-display text-lg font-semibold">{match.job?.title}</p>
            </div>

            <div className="rounded-lg border border-border/70 bg-muted/40 p-4">
              <p className="text-sm">
                <span className="font-medium">AI reasoning: </span>
                {match.reasoning}
              </p>
            </div>

            {match.above_threshold ? (
              <Button size="sm" onClick={() => setPromoting(true)}>
                <UserPlus className="size-3.5" /> Promote to Submission
              </Button>
            ) : null}

            <Separator />

            <NotesSection candidateId={match.candidate_id} jobId={match.job_id} />
          </div>
        )}
      </DialogContent>

      {promoting && match && <SubmissionDialog isNew prefillMatchId={match.id} onClose={() => setPromoting(false)} />}
    </Dialog>
  );
}
