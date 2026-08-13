import { useMutation, useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

/** Re-encodes an already-uploaded resume file as base64 so a brand new Submission row can carry
 *  its own independent copy of the same bytes — the API only ever accepts fresh base64 on create,
 *  it never copies file bytes server-side from another row. Best-effort: if this fails (network
 *  hiccup, permission denied), the new submission is still created, just without the file. */
async function fetchResumeAsBase64(submissionId: number): Promise<{ base64: string; mime: string; fileName: string } | null> {
  try {
    const res = await fetch(trackerApi.resumeFileUrl(submissionId));
    if (!res.ok) return null;
    const mime = res.headers.get("Content-Type") || "application/octet-stream";
    const disposition = res.headers.get("Content-Disposition") || "";
    const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] || "resume";
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    return { base64: btoa(binary), mime, fileName };
  } catch {
    return null;
  }
}

/**
 * A focused "submit this same candidate to another position/client" flow, opened from the
 * candidate's own Submission detail page. Unlike the full SubmissionDialog (candidate identity +
 * every tracker field), this only ever asks for what changes between submissions of the SAME
 * candidate — the position/JD being submitted against, and the rate/currency/comments for that
 * specific submission — then carries every candidate-identity field (name, contact info, resume,
 * extracted profile) forward from the source submission automatically.
 */
export function CreateSubmissionForCandidateDialog({
  source,
  onClose,
  onCreated,
}: {
  source: Submission;
  onClose: () => void;
  onCreated: (created: Submission) => void;
}) {
  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  const { data: jdLibrary } = useQuery({ queryKey: ["jd-library"], queryFn: trackerApi.jdLibrary });
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });

  const [positionId, setPositionId] = useState<number | null>(null);
  const [jdId, setJdId] = useState<number | null>(null);
  const [resourceRateHr, setResourceRateHr] = useState("");
  const [customerRateHr, setCustomerRateHr] = useState("");
  const [currency, setCurrency] = useState(source.currency || "USD");
  const [comments, setComments] = useState("");

  // Picking a Position auto-selects the JD it's already linked to — the vast majority of the
  // time there's exactly one correct answer. Still overridable: a position can be re-pointed at a
  // different JD library entry (e.g. submitting against a draft/alternate version).
  useEffect(() => {
    if (!positionId) return;
    const position = (positions ?? []).find((p) => p.id === positionId);
    if (position?.jd_library_id) setJdId(position.jd_library_id);
  }, [positionId, positions]);

  const create = useMutation({
    mutationFn: async () => {
      const carriedResume = source.has_resume_file ? await fetchResumeAsBase64(source.id) : null;
      return trackerApi.createSubmission({
        candidateName: source.candidate_name,
        email: source.email,
        phone: source.phone,
        candidateRegion: source.candidate_region,
        currentLocation: source.current_location,
        workAuthorization: source.work_authorization,
        availabilityNotice: source.availability_notice,
        sourceVendor: source.source_vendor,
        recruiterOwner: source.recruiter_owner,
        recruiterUserId: source.recruiter_user_id,
        candidateId: source.candidate_id,
        currentEmployer: source.current_employer,
        totalExperience: source.total_experience,
        education: source.education,
        skills: source.skills,
        certifications: source.certifications,
        resumeText: source.resume_text,
        resumeFileName: carriedResume?.fileName ?? source.resume_file_name,
        resumeFileBase64: carriedResume?.base64 ?? null,
        resumeFileMime: carriedResume?.mime ?? null,
        positionId,
        currency,
        resourceRateHr: resourceRateHr ? Number(resourceRateHr) : null,
        customerRateHr: customerRateHr ? Number(customerRateHr) : null,
        comments: comments || null,
      });
    },
    onSuccess: (created) => {
      toast.success(`New submission created for ${created.candidate_name}`);
      onCreated(created);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const currencies = lists?.currency ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">Create Submission</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Submit <span className="font-medium text-foreground">{source.candidate_name}</span> to a client. Fill in rates to
            auto-calculate the margin.
          </p>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label className="mb-1.5">Position *</Label>
            <Select value={positionId != null ? String(positionId) : undefined} onValueChange={(v) => setPositionId(Number(v))}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select a position" /></SelectTrigger>
              <SelectContent>
                {(positions ?? []).map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>{p.position_code} – {p.position}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5">Job Description *</Label>
            <Select value={jdId != null ? String(jdId) : undefined} onValueChange={(v) => setJdId(Number(v))}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select a job description" /></SelectTrigger>
              <SelectContent>
                {(jdLibrary ?? []).map((jd) => (
                  <SelectItem key={jd.id} value={String(jd.id)}>{jd.jd_code} – {jd.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5">Resource Rate ($/hr)</Label>
              <Input type="number" step="0.01" value={resourceRateHr} onChange={(e) => setResourceRateHr(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5">Customer Rate ($/hr)</Label>
              <Input type="number" step="0.01" value={customerRateHr} onChange={(e) => setCustomerRateHr(e.target.value)} />
            </div>
          </div>
          <div>
            <Label className="mb-1.5">Currency</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{currencies.map((c) => <SelectItem key={c.id} value={c.value}>{c.value}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5">Comments</Label>
            <Textarea placeholder="Optional notes for this submission…" value={comments} onChange={(e) => setComments(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
            <Button variant="gold" onClick={() => create.mutate()} disabled={create.isPending || !positionId || !jdId}>
              {create.isPending ? <Spinner className="size-3.5" /> : <Send className="size-3.5" />} Create Submission
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
