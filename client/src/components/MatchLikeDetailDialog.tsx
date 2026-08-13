import type { Match } from "@/lib/api";
import type { MatchLike } from "@/lib/matchLike";
import type { Submission } from "@/lib/tracker-api";
import { MatchDetailDialog } from "@/components/MatchDetailDialog";
import { SubmissionDialog } from "@/components/SubmissionDialog";

/** Opens the right detail view for a merged Shortlisted/Rejected/Summary row, whichever system it came from. */
export function MatchLikeDetailDialog({ match, onClose }: { match: MatchLike | null; onClose: () => void }) {
  if (!match) return null;
  if (match.source === "resume") {
    return <MatchDetailDialog match={match.raw as Match} onClose={onClose} />;
  }
  return <SubmissionDialog submission={match.raw as Submission} isNew={false} onClose={onClose} />;
}
