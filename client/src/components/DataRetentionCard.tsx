import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { trackerApi, type RetentionPreview } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Manual-only data retention: nothing is ever deleted on a schedule. HR picks an age cutoff,
 * previews exactly what qualifies, then confirms before anything is actually removed. Only
 * Rejected/Withdrawn/Closed Submissions and Closed Positions are ever eligible — Joined
 * submissions (successful placements) are never touched, on any cutoff.
 */
export function DataRetentionCard() {
  const queryClient = useQueryClient();
  const [months, setMonths] = useState("12");
  const [preview, setPreview] = useState<RetentionPreview | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const parsedMonths = Number(months);
  const isValid = Number.isFinite(parsedMonths) && parsedMonths >= 1;

  const previewMutation = useMutation({
    mutationFn: () => trackerApi.previewPurge(parsedMonths),
    onSuccess: (result) => {
      setPreview(result);
      if (result.submissions === 0 && result.positions === 0) {
        toast.info("Nothing matches that cutoff — no closed/rejected/withdrawn records are older than that.");
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const purgeMutation = useMutation({
    mutationFn: () => trackerApi.purgeOldRecords(parsedMonths),
    onSuccess: (result) => {
      toast.success(`Deleted ${result.submissions} submission(s) and ${result.positions} position(s)`);
      setPreview(null);
      setConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      queryClient.invalidateQueries({ queryKey: ["positions"] });
      queryClient.invalidateQueries({ queryKey: ["tracker", "dashboard"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-display text-base">Data Retention</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground max-w-2xl">
          Permanently delete Rejected, Withdrawn, or Closed submissions — and Closed positions —
          that haven't been updated in a while. This never runs on its own; nothing is deleted
          until you preview the count below and confirm. Joined submissions are never eligible,
          regardless of age.
        </p>
        <div className="flex items-end gap-3 flex-wrap">
          <div className="space-y-1.5">
            <Label htmlFor="retention-months">Older than (months)</Label>
            <Input
              id="retention-months"
              type="number"
              min={1}
              step={1}
              className="w-32"
              value={months}
              onChange={(e) => {
                setMonths(e.target.value);
                setPreview(null);
              }}
            />
          </div>
          <Button variant="outline" disabled={!isValid || previewMutation.isPending} onClick={() => previewMutation.mutate()}>
            Preview
          </Button>
          {preview && (preview.submissions > 0 || preview.positions > 0) && (
            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
              <Trash2 className="size-4" /> Purge old records
            </Button>
          )}
        </div>
        {preview && (
          <p className="text-sm">
            <span className="font-medium">{preview.submissions}</span> submission(s) and{" "}
            <span className="font-medium">{preview.positions}</span> position(s) match this cutoff.
          </p>
        )}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Permanently delete these records?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {preview?.submissions ?? 0} submission(s) and {preview?.positions ?? 0}{" "}
              position(s) older than {months} month(s). This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={purgeMutation.isPending} onClick={() => purgeMutation.mutate()}>
              Delete permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
