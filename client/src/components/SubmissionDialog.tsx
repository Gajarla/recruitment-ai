import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { isHrOrAdmin, ROLE_REGION } from "@/lib/auth-api";
import { trackerApi, type Submission, type SubmissionInput } from "@/lib/tracker-api";
import { QuickCreatePositionDialog } from "@/components/QuickCreatePositionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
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

/** True if two position titles are close enough to treat as the same role — an exact
 *  case-insensitive match, or either one containing the other (e.g. "Java Developer" vs
 *  "Senior Java Developer") — so trivial wording differences don't trigger an unnecessary
 *  "create a new position?" prompt for a role that already exists. */
function titlesRoughlyMatch(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

type FormState = {
  candidateName: string;
  email: string;
  phone: string;
  positionId: number | null;
  candidateRegion: string;
  regionFit: string;
  currentLocation: string;
  workAuthorization: string;
  availabilityNotice: string;
  sourceVendor: string;
  recruiterOwner: string;
  recruiterUserId: number | null;
  currency: string;
  resourceRateHr: string;
  customerRateHr: string;
  status: string;
  interviewRound: string;
  nextAction: string;
  followUpDate: string;
  submittedOn: string;
  comments: string;
  resumeLink: string;
  candidateId: number | null;
  matchId: number | null;
  resumeText: string;
  resumeFileName: string;
  resumeFileBase64: string;
  resumeFileMime: string;
  currentEmployer: string;
  totalExperience: string;
  education: string;
  skills: string;
  certifications: string;
};

const EMPTY: FormState = {
  candidateName: "",
  email: "",
  phone: "",
  positionId: null,
  candidateRegion: "",
  regionFit: "",
  currentLocation: "",
  workAuthorization: "",
  availabilityNotice: "",
  sourceVendor: "",
  recruiterOwner: "",
  recruiterUserId: null,
  currency: "USD",
  resourceRateHr: "",
  customerRateHr: "",
  status: "New",
  interviewRound: "Not Scheduled",
  nextAction: "",
  followUpDate: "",
  submittedOn: "",
  comments: "",
  resumeLink: "",
  candidateId: null,
  matchId: null,
  resumeText: "",
  resumeFileName: "",
  resumeFileBase64: "",
  resumeFileMime: "",
  currentEmployer: "",
  totalExperience: "",
  education: "",
  skills: "",
  certifications: "",
};

/** Maps an existing (snake_case) Submission row into the form's (camelCase) shape. */
function fromSubmission(s: Submission): FormState {
  return {
    candidateName: s.candidate_name ?? "",
    email: s.email ?? "",
    phone: s.phone ?? "",
    positionId: s.position_id ?? null,
    candidateRegion: s.candidate_region ?? "",
    regionFit: s.region_fit ?? "",
    currentLocation: s.current_location ?? "",
    workAuthorization: s.work_authorization ?? "",
    availabilityNotice: s.availability_notice ?? "",
    sourceVendor: s.source_vendor ?? "",
    recruiterOwner: s.recruiter_owner ?? "",
    recruiterUserId: s.recruiter_user_id ?? null,
    currency: s.currency ?? "USD",
    resourceRateHr: s.resource_rate_hr != null ? String(s.resource_rate_hr) : "",
    customerRateHr: s.customer_rate_hr != null ? String(s.customer_rate_hr) : "",
    status: s.status ?? "New",
    interviewRound: s.interview_round ?? "Not Scheduled",
    nextAction: s.next_action ?? "",
    followUpDate: s.follow_up_date ?? "",
    submittedOn: s.submitted_on ?? "",
    comments: s.comments ?? "",
    resumeLink: s.resume_link ?? "",
    candidateId: s.candidate_id ?? null,
    matchId: s.match_id ?? null,
    resumeText: s.resume_text ?? "",
    resumeFileName: s.resume_file_name ?? "",
    // Deliberately not populated from the fetched row — the file bytes are never part of a
    // Submission payload (see has_resume_file). Only set when a new file is uploaded this session.
    resumeFileBase64: "",
    resumeFileMime: "",
    currentEmployer: s.current_employer ?? "",
    totalExperience: s.total_experience ?? "",
    education: s.education ?? "",
    skills: s.skills ?? "",
    certifications: s.certifications ?? "",
  };
}

function fromForm(form: FormState): SubmissionInput {
  return {
    candidateName: form.candidateName,
    email: form.email || null,
    phone: form.phone || null,
    positionId: form.positionId,
    candidateRegion: form.candidateRegion,
    regionFit: form.regionFit || null,
    currentLocation: form.currentLocation || null,
    workAuthorization: form.workAuthorization || null,
    availabilityNotice: form.availabilityNotice || null,
    sourceVendor: form.sourceVendor || null,
    recruiterOwner: form.recruiterOwner || null,
    recruiterUserId: form.recruiterUserId,
    currency: form.currency,
    resourceRateHr: form.resourceRateHr ? Number(form.resourceRateHr) : null,
    customerRateHr: form.customerRateHr ? Number(form.customerRateHr) : null,
    status: form.status,
    interviewRound: form.interviewRound || null,
    nextAction: form.nextAction || null,
    followUpDate: form.followUpDate || null,
    submittedOn: form.submittedOn || null,
    comments: form.comments || null,
    resumeLink: form.resumeLink || null,
    candidateId: form.candidateId,
    matchId: form.matchId,
    resumeText: form.resumeText || null,
    resumeFileName: form.resumeFileName || null,
    resumeFileBase64: form.resumeFileBase64 || null,
    resumeFileMime: form.resumeFileMime || null,
    currentEmployer: form.currentEmployer || null,
    totalExperience: form.totalExperience || null,
    education: form.education || null,
    skills: form.skills || null,
    certifications: form.certifications || null,
  };
}

/**
 * Create/edit dialog for a Submission. Also doubles as the "Promote to
 * Submission" flow: pass `prefillMatchId` to pre-fill candidate/position from
 * an already AI-shortlisted match.
 */
export function SubmissionDialog({
  submission,
  isNew,
  prefillMatchId,
  prefillPositionId,
  onClose,
}: {
  submission?: Submission;
  isNew: boolean;
  prefillMatchId?: number;
  /** Pre-selects a Position when opened fresh from that Position's own detail page ("Add
   *  Candidates") — distinct from prefillMatchId, which pulls a whole candidate record from an
   *  already-scored match. */
  prefillPositionId?: number;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const isHr = isHrOrAdmin(user?.role);
  const lockedRegion = user ? ROLE_REGION[user.role] : null;
  const queryClient = useQueryClient();

  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });
  const { data: users } = useQuery({ queryKey: ["users"], queryFn: trackerApi.users, enabled: isHr });
  const { data: prefill } = useQuery({
    queryKey: ["submissions", "prefill", prefillMatchId],
    queryFn: () => trackerApi.prefillFromMatch(prefillMatchId!),
    enabled: isNew && prefillMatchId !== undefined,
  });

  const [form, setForm] = useState<FormState>(EMPTY);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [suggestedPositionTitle, setSuggestedPositionTitle] = useState<string | null>(null);
  const [showPositionPrompt, setShowPositionPrompt] = useState(false);
  const [showQuickCreatePosition, setShowQuickCreatePosition] = useState(false);

  useEffect(() => {
    if (submission) {
      setForm(fromSubmission(submission));
    } else if (isNew) {
      setForm({
        ...EMPTY,
        candidateRegion: lockedRegion ?? "",
        recruiterOwner: user?.name ?? "",
        positionId: prefillPositionId ?? null,
      });
    }
  }, [submission, isNew, lockedRegion, user?.name, prefillPositionId]);

  useEffect(() => {
    if (isNew && prefill) {
      setForm((f) => ({
        ...f,
        candidateName: prefill.candidateName || f.candidateName,
        email: prefill.email || f.email,
        phone: prefill.phone || f.phone,
        positionId: prefill.positionId ?? f.positionId,
        candidateRegion: lockedRegion ?? prefill.defaultRegion ?? f.candidateRegion,
        candidateId: prefill.candidateId,
        matchId: prefill.matchId,
      }));
    }
  }, [isNew, prefill, lockedRegion]);

  const extract = useMutation({
    mutationFn: (file: File) => trackerApi.extractSubmissionDoc(file),
    onSuccess: (result) => {
      const suggestedTitle = result.suggested.targetPositionTitle;
      const match = suggestedTitle ? (positions ?? []).find((p) => titlesRoughlyMatch(p.position, suggestedTitle)) : undefined;

      setForm((f) => ({
        ...f,
        candidateName: result.suggested.candidateName || f.candidateName,
        email: result.suggested.email || f.email,
        phone: result.suggested.phone || f.phone,
        currentLocation: result.suggested.currentLocation || f.currentLocation,
        workAuthorization: result.suggested.workAuthorization || f.workAuthorization,
        availabilityNotice: result.suggested.availabilityNotice || f.availabilityNotice,
        comments: result.suggested.comments || f.comments,
        currentEmployer: result.suggested.currentEmployer || f.currentEmployer,
        totalExperience: result.suggested.totalExperience || f.totalExperience,
        education: result.suggested.education || f.education,
        skills: result.suggested.skills || f.skills,
        certifications: result.suggested.certifications || f.certifications,
        resumeText: result.resumeText,
        resumeFileName: result.resumeFileName,
        resumeFileBase64: result.resumeFileBase64,
        resumeFileMime: result.resumeFileMime,
        positionId: match ? match.id : f.positionId,
      }));

      if (match) {
        toast.success(`Extracted — matched to existing position "${match.position}"`);
      } else if (suggestedTitle) {
        setSuggestedPositionTitle(suggestedTitle);
        setShowPositionPrompt(true);
      } else {
        toast.success("Extracted — review the fields below before saving");
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["submissions"] });
    queryClient.invalidateQueries({ queryKey: ["tracker", "dashboard"] });
  };

  const save = useMutation({
    mutationFn: () => (isNew ? trackerApi.createSubmission(fromForm(form)) : trackerApi.updateSubmission(submission!.id, fromForm(form))),
    onSuccess: () => {
      toast.success(isNew ? "Submission created" : "Submission updated");
      invalidateAll();
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: () => trackerApi.deleteSubmission(submission!.id),
    onSuccess: () => {
      toast.success("Submission deleted");
      invalidateAll();
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const marginHr =
    form.resourceRateHr && form.customerRateHr ? (Number(form.customerRateHr) - Number(form.resourceRateHr)).toFixed(2) : null;
  const marginPct =
    marginHr && Number(form.customerRateHr) ? ((Number(marginHr) / Number(form.customerRateHr)) * 100).toFixed(1) : null;

  const regions = lists?.region ?? [];
  const statuses = lists?.candidate_status ?? [];
  const workAuths = lists?.work_authorization ?? [];
  const currencies = lists?.currency ?? [];
  const rounds = lists?.interview_round ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            {isNew ? "New Submission" : submission?.candidate_name}
            {!isNew && submission && <Badge variant="outline">{submission.submission_code}</Badge>}
          </DialogTitle>
          {!isNew && submission && (
            <p className="text-xs text-muted-foreground">Last updated {new Date(submission.updated_at).toLocaleString()}</p>
          )}
        </DialogHeader>

        <div className="space-y-5">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) extract.mutate(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={extract.isPending}
              className="w-full flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-input hover:border-primary/40 hover:bg-accent/50 transition-colors py-4 text-sm text-muted-foreground disabled:opacity-60"
            >
              {extract.isPending ? (
                <>
                  <Spinner className="size-4" /> Scanning and reading resume…
                </>
              ) : form.resumeFileName ? (
                <>
                  <FileCheck2 className="size-4 text-success" /> {form.resumeFileName} attached — click to replace
                </>
              ) : (
                <>
                  <Upload className="size-4" /> Upload a resume (PDF or DOCX, max 1 MB) to auto-fill this form
                </>
              )}
            </button>
          </div>

          {!isNew && submission?.ai_score != null && (
            <div className="rounded-lg border border-border/70 bg-muted/40 p-4">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-eyebrow">AI Fit — Position × Submission</span>
                <Badge variant={submission.ai_above_threshold ? "success" : "destructive"}>{submission.ai_score}%</Badge>
              </div>
              <p className="text-sm text-muted-foreground">{submission.ai_reasoning}</p>
              {submission.ai_scored_at && (
                <p className="text-xs text-muted-foreground/70 mt-1.5">
                  Scored {new Date(submission.ai_scored_at).toLocaleString()} — recalculates automatically when
                  the submission or its position changes.
                </p>
              )}
            </div>
          )}

          <div>
            <p className="text-eyebrow mb-2">Candidate</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="col-span-2">
                <Label className="mb-1.5">Candidate Name</Label>
                <Input value={form.candidateName} onChange={(e) => setForm({ ...form, candidateName: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Phone</Label>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="col-span-2">
                <Label className="mb-1.5">Email</Label>
                <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Current Location</Label>
                <Input value={form.currentLocation} onChange={(e) => setForm({ ...form, currentLocation: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Work Authorization</Label>
                <Select value={form.workAuthorization || undefined} onValueChange={(v) => setForm({ ...form, workAuthorization: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>{workAuths.map((w) => <SelectItem key={w.id} value={w.value}>{w.value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Availability / Notice</Label>
                <Input value={form.availabilityNotice} onChange={(e) => setForm({ ...form, availabilityNotice: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Source / Vendor</Label>
                <Input value={form.sourceVendor} onChange={(e) => setForm({ ...form, sourceVendor: e.target.value })} />
              </div>
              <div className="col-span-2">
                <Label className="mb-1.5">Resume / Profile Link</Label>
                <Input value={form.resumeLink} onChange={(e) => setForm({ ...form, resumeLink: e.target.value })} />
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <p className="text-eyebrow mb-2">Profile</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="mb-1.5">Current Employer</Label>
                <Input value={form.currentEmployer} onChange={(e) => setForm({ ...form, currentEmployer: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Total Experience</Label>
                <Input value={form.totalExperience} onChange={(e) => setForm({ ...form, totalExperience: e.target.value })} placeholder="e.g. 8 years" />
              </div>
              <div>
                <Label className="mb-1.5">Education</Label>
                <Input value={form.education} onChange={(e) => setForm({ ...form, education: e.target.value })} placeholder="e.g. B.S. Computer Science, MIT" />
              </div>
              <div className="col-span-3 sm:col-span-2">
                <Label className="mb-1.5">Skills</Label>
                <Input value={form.skills} onChange={(e) => setForm({ ...form, skills: e.target.value })} placeholder="Comma-separated, e.g. React, Node.js, AWS" />
              </div>
              <div>
                <Label className="mb-1.5">Certifications</Label>
                <Input value={form.certifications} onChange={(e) => setForm({ ...form, certifications: e.target.value })} placeholder="Comma-separated" />
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <p className="text-eyebrow mb-2">Position &amp; Region</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="col-span-2">
                <Label className="mb-1.5">Position</Label>
                <Select value={form.positionId != null ? String(form.positionId) : undefined} onValueChange={(v) => setForm({ ...form, positionId: Number(v) })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select a position" /></SelectTrigger>
                  <SelectContent>{(positions ?? []).map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.position}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Recruiter / Owner</Label>
                {isHr ? (
                  <Select
                    value={form.recruiterUserId != null ? String(form.recruiterUserId) : undefined}
                    onValueChange={(v) => {
                      const picked = (users ?? []).find((u) => u.id === Number(v));
                      setForm({ ...form, recruiterUserId: Number(v), recruiterOwner: picked?.name ?? form.recruiterOwner });
                    }}
                  >
                    <SelectTrigger className="w-full"><SelectValue placeholder="Select recruiter" /></SelectTrigger>
                    <SelectContent>
                      {(users ?? []).map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input value={form.recruiterOwner} disabled />
                )}
              </div>
              <div>
                <Label className="mb-1.5">Candidate Region</Label>
                <Select disabled={!!lockedRegion} value={form.candidateRegion || undefined} onValueChange={(v) => setForm({ ...form, candidateRegion: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select region" /></SelectTrigger>
                  <SelectContent>{regions.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Region Fit</Label>
                <Select value={form.regionFit || undefined} onValueChange={(v) => setForm({ ...form, regionFit: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>{regions.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Submitted On</Label>
                <Input type="date" value={form.submittedOn} onChange={(e) => setForm({ ...form, submittedOn: e.target.value })} />
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <p className="text-eyebrow mb-2">Rates &amp; Margin</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <Label className="mb-1.5">Currency</Label>
                <Select value={form.currency} onValueChange={(v) => setForm({ ...form, currency: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{currencies.map((c) => <SelectItem key={c.id} value={c.value}>{c.value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Resource Rate / Hr</Label>
                <Input type="number" step="0.01" value={form.resourceRateHr} onChange={(e) => setForm({ ...form, resourceRateHr: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Customer Rate / Hr</Label>
                <Input type="number" step="0.01" value={form.customerRateHr} onChange={(e) => setForm({ ...form, customerRateHr: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Margin</Label>
                <div className="h-9 flex items-center text-sm text-muted-foreground">
                  {marginHr != null ? `${marginHr} / hr (${marginPct}%)` : "—"}
                </div>
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <p className="text-eyebrow mb-2">Status &amp; Follow-up</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="mb-1.5">Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{statuses.map((s) => <SelectItem key={s.id} value={s.value}>{s.value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Interview Round</Label>
                <Select value={form.interviewRound} onValueChange={(v) => setForm({ ...form, interviewRound: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{rounds.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Follow-up Date</Label>
                <Input type="date" value={form.followUpDate} onChange={(e) => setForm({ ...form, followUpDate: e.target.value })} />
              </div>
              <div className="col-span-3">
                <Label className="mb-1.5">Next Action</Label>
                <Input value={form.nextAction} onChange={(e) => setForm({ ...form, nextAction: e.target.value })} />
              </div>
              <div className="col-span-3">
                <Label className="mb-1.5">Comments</Label>
                <Textarea value={form.comments} onChange={(e) => setForm({ ...form, comments: e.target.value })} />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending || !form.candidateName || !form.candidateRegion}>
              {isNew ? "Create Submission" : "Save changes"}
            </Button>
            {!isNew && (
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => window.confirm("Delete this submission?") && remove.mutate()}
                disabled={remove.isPending}
              >
                <Trash2 className="size-3.5" /> Delete
              </Button>
            )}
          </div>
        </div>
      </DialogContent>

      <AlertDialog open={showPositionPrompt} onOpenChange={setShowPositionPrompt}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Create a new position?</AlertDialogTitle>
            <AlertDialogDescription>
              This resume looks like it's for "{suggestedPositionTitle}", which isn't one of the current
              positions. Create it now so this submission can be linked to it? You can still pick a different
              position afterward, or attach one later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No, I'll pick manually</AlertDialogCancel>
            <AlertDialogAction onClick={() => setShowQuickCreatePosition(true)}>Yes, create it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {showQuickCreatePosition && (
        <QuickCreatePositionDialog
          initialTitle={suggestedPositionTitle ?? ""}
          onClose={() => setShowQuickCreatePosition(false)}
          onCreated={(created) => {
            setForm((f) => ({ ...f, positionId: created.id }));
            queryClient.invalidateQueries({ queryKey: ["positions"] });
            setShowQuickCreatePosition(false);
          }}
        />
      )}
    </Dialog>
  );
}
