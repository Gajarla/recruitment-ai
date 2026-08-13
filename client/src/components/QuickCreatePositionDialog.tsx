import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trackerApi, type Position } from "@/lib/tracker-api";
import { suggestCode } from "@/pages/Positions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * A lighter-weight "create just enough of a Position to link this Submission to it" flow, opened
 * from inside SubmissionDialog when an uploaded resume looks like it's for a role that doesn't
 * exist yet. Deliberately skips the JD upload/extraction tab from the full Positions screen —
 * the goal here is to unblock the submission, not fully staff out the requisition; the recruiter
 * can always open it from Positions afterward to fill in the rest.
 */
export function QuickCreatePositionDialog({
  initialTitle,
  onClose,
  onCreated,
}: {
  initialTitle: string;
  onClose: () => void;
  onCreated: (position: Position) => void;
}) {
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });
  const [position, setPosition] = useState(initialTitle);
  const [positionCode, setPositionCode] = useState(suggestCode(initialTitle));
  const [businessArea, setBusinessArea] = useState("");
  const [preferredRegion1, setPreferredRegion1] = useState("");
  const [priority, setPriority] = useState("High");

  useEffect(() => {
    setPosition(initialTitle);
    setPositionCode(suggestCode(initialTitle));
  }, [initialTitle]);

  const create = useMutation({
    mutationFn: () =>
      trackerApi.createPosition({
        position,
        positionCode,
        businessArea: businessArea || null,
        preferredRegion1: preferredRegion1 || null,
        priority,
        positionStatus: "Open",
      }),
    onSuccess: (created) => {
      toast.success(`Position "${created.position}" created`);
      onCreated(created);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const regions = lists?.region ?? [];
  const priorities = lists?.priority ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">New Position</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Just enough to link this submission — open it from the Positions screen afterward to add the rest
            (JD, target submissions, hiring manager, etc.).
          </p>
          <div>
            <Label className="mb-1.5">Position</Label>
            <Input value={position} onChange={(e) => setPosition(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5">Position Code</Label>
              <Input value={positionCode} onChange={(e) => setPositionCode(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5">Priority</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{priorities.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Business Area</Label>
              <Input value={businessArea} onChange={(e) => setBusinessArea(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5">Preferred Region</Label>
              <Select value={preferredRegion1 || undefined} onValueChange={setPreferredRegion1}>
                <SelectTrigger className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{regions.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => create.mutate()} disabled={create.isPending || !position.trim() || !positionCode.trim()}>
              Create &amp; link
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
