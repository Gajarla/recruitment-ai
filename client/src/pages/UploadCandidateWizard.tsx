import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronLeft, FileCheck2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { ROLE_REGION } from "@/lib/auth-api";
import { trackerApi, type Submission } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

const STEP_LABELS = ["Upload Resume", "Review Extraction", "Assign & Match", "Complete"];

type WizardForm = {
  candidateName: string;
  email: string;
  phone: string;
  currentLocation: string;
  workAuthorization: string;
  availabilityNotice: string;
  currentEmployer: string;
  totalExperience: string;
  education: string;
  skills: string;
  certifications: string;
  resumeText: string;
  resumeFileName: string;
  resumeFileBase64: string;
  resumeFileMime: string;
  positionId: number | null;
  candidateRegion: string;
  recruiterOwner: string;
  sourceVendor: string;
};

const EMPTY_FORM: WizardForm = {
  candidateName: "",
  email: "",
  phone: "",
  currentLocation: "",
  workAuthorization: "",
  availabilityNotice: "",
  currentEmployer: "",
  totalExperience: "",
  education: "",
  skills: "",
  certifications: "",
  resumeText: "",
  resumeFileName: "",
  resumeFileBase64: "",
  resumeFileMime: "",
  positionId: null,
  candidateRegion: "",
  recruiterOwner: "",
  sourceVendor: "",
};

function StepIndicator({ step }: { step: number }) {
  return (
    <div className="flex items-start justify-center flex-wrap gap-y-4">
      {STEP_LABELS.map((label, i) => {
        const n = i + 1;
        const active = n === step;
        const done = n < step;
        return (
          <div key={label} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5 w-24">
              <div
                className={`flex size-9 items-center justify-center rounded-full border-2 font-display text-sm font-bold shrink-0 ${
                  done
                    ? "border-gold bg-gold text-gold-foreground"
                    : active
                      ? "border-gold text-gold"
                      : "border-border text-muted-foreground"
                }`}
              >
                {done ? <CheckCircle2 className="size-4" /> : n}
              </div>
              <span className={`text-xs text-center ${active || done ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                {label}
              </span>
            </div>
            {n < STEP_LABELS.length && <div className={`h-px w-10 sm:w-16 mx-1 mb-5 ${done ? "bg-gold" : "bg-border"}`} />}
          </div>
        );
      })}
    </div>
  );
}

export default function UploadCandidateWizard() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const lockedRegion = user ? ROLE_REGION[user.role] : null;
  const queryClient = useQueryClient();

  const [step, setStep] = useState(1);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [form, setForm] = useState<WizardForm>({
    ...EMPTY_FORM,
    candidateRegion: lockedRegion ?? "",
    recruiterOwner: user?.name ?? "",
  });
  const [created, setCreated] = useState<Submission | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });

  const extract = useMutation({
    mutationFn: (file: File) => trackerApi.extractSubmissionDoc(file),
    onSuccess: (result) => {
      setForm((f) => ({
        ...f,
        candidateName: result.suggested.candidateName || f.candidateName,
        email: result.suggested.email || f.email,
        phone: result.suggested.phone || f.phone,
        currentLocation: result.suggested.currentLocation || f.currentLocation,
        workAuthorization: result.suggested.workAuthorization || f.workAuthorization,
        availabilityNotice: result.suggested.availabilityNotice || f.availabilityNotice,
        currentEmployer: result.suggested.currentEmployer || f.currentEmployer,
        totalExperience: result.suggested.totalExperience || f.totalExperience,
        education: result.suggested.education || f.education,
        skills: result.suggested.skills || f.skills,
        certifications: result.suggested.certifications || f.certifications,
        resumeText: result.resumeText,
        resumeFileName: result.resumeFileName,
        resumeFileBase64: result.resumeFileBase64,
        resumeFileMime: result.resumeFileMime,
      }));
      toast.success("Resume parsed — review the extracted details");
      setStep(2);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const create = useMutation({
    mutationFn: () =>
      trackerApi.createSubmission({
        candidateName: form.candidateName,
        email: form.email || null,
        phone: form.phone || null,
        positionId: form.positionId,
        candidateRegion: form.candidateRegion,
        regionFit: null,
        currentLocation: form.currentLocation || null,
        workAuthorization: form.workAuthorization || null,
        availabilityNotice: form.availabilityNotice || null,
        sourceVendor: form.sourceVendor || null,
        recruiterOwner: form.recruiterOwner || null,
        recruiterUserId: null,
        currency: "USD",
        resourceRateHr: null,
        customerRateHr: null,
        status: "New",
        interviewRound: "Not Scheduled",
        nextAction: null,
        followUpDate: null,
        submittedOn: null,
        comments: null,
        resumeLink: null,
        candidateId: null,
        matchId: null,
        resumeText: form.resumeText || null,
        resumeFileName: form.resumeFileName || null,
        resumeFileBase64: form.resumeFileBase64 || null,
        resumeFileMime: form.resumeFileMime || null,
        currentEmployer: form.currentEmployer || null,
        totalExperience: form.totalExperience || null,
        education: form.education || null,
        skills: form.skills || null,
        certifications: form.certifications || null,
      }),
    onSuccess: (submission) => {
      setCreated(submission);
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      queryClient.invalidateQueries({ queryKey: ["tracker", "dashboard"] });
      setStep(4);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resetWizard = () => {
    setStep(1);
    setPendingFile(null);
    setCreated(null);
    setForm({ ...EMPTY_FORM, candidateRegion: lockedRegion ?? "", recruiterOwner: user?.name ?? "" });
  };

  const regions = lists?.region ?? [];
  const workAuths = lists?.work_authorization ?? [];

  return (
    <div className="space-y-6">
      <div>
        <button onClick={() => navigate("/candidates")} className="text-muted-foreground hover:text-foreground -ml-1 mb-1" aria-label="Back to candidates">
          <ChevronLeft className="size-5" />
        </button>
        <h1 className="font-display text-3xl font-bold tracking-tight">Upload Candidate</h1>
        <p className="text-sm text-muted-foreground mt-1">Multi-step wizard to ingest, parse, and evaluate a candidate profile.</p>
      </div>

      <StepIndicator step={step} />

      <Card>
        <CardContent className="pt-6 space-y-5">
          {step === 1 && (
            <>
              <div>
                <p className="font-display text-lg font-semibold">Step 1: Resume Upload</p>
                <p className="text-sm text-muted-foreground mt-0.5">Upload a PDF or DOCX file. AI will extract the profile details automatically.</p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setPendingFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-input hover:border-primary/40 hover:bg-accent/50 transition-colors py-12 text-center"
              >
                {pendingFile ? (
                  <>
                    <FileCheck2 className="size-8 text-success" />
                    <p className="font-medium">{pendingFile.name}</p>
                    <p className="text-xs text-muted-foreground">Click to choose a different file</p>
                  </>
                ) : (
                  <>
                    <span className="flex size-12 items-center justify-center rounded-full bg-accent">
                      <Upload className="size-5 text-gold" />
                    </span>
                    <p className="font-medium">Click or drag file to upload</p>
                    <p className="text-xs text-muted-foreground">PDF or DOCX · Max 1 MB</p>
                  </>
                )}
              </button>

              <div className="flex justify-end pt-2">
                <Button
                  onClick={() => pendingFile && extract.mutate(pendingFile)}
                  disabled={!pendingFile || extract.isPending}
                >
                  {extract.isPending ? (
                    <>
                      <Spinner className="size-4" /> Reading resume…
                    </>
                  ) : (
                    "Upload & Extract →"
                  )}
                </Button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <p className="font-display text-lg font-semibold">Step 2: Review Extraction</p>
                <p className="text-sm text-muted-foreground mt-0.5">Confirm or correct what the AI pulled from the resume before continuing.</p>
              </div>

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

              <div className="flex items-center justify-between pt-2">
                <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
                <Button onClick={() => setStep(3)} disabled={!form.candidateName.trim()}>Continue →</Button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div>
                <p className="font-display text-lg font-semibold">Step 3: Assign &amp; Match</p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Pick a position to assign this candidate to — AI matching runs automatically once created.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="mb-1.5">Position</Label>
                  <Select value={form.positionId != null ? String(form.positionId) : undefined} onValueChange={(v) => setForm({ ...form, positionId: Number(v) })}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Select a position" /></SelectTrigger>
                    <SelectContent>{(positions ?? []).map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.position}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5">Candidate Region</Label>
                  <Select disabled={!!lockedRegion} value={form.candidateRegion || undefined} onValueChange={(v) => setForm({ ...form, candidateRegion: v })}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Select region" /></SelectTrigger>
                    <SelectContent>{regions.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5">Recruiter / Owner</Label>
                  <Input value={form.recruiterOwner} onChange={(e) => setForm({ ...form, recruiterOwner: e.target.value })} />
                </div>
                <div>
                  <Label className="mb-1.5">Source / Vendor</Label>
                  <Input value={form.sourceVendor} onChange={(e) => setForm({ ...form, sourceVendor: e.target.value })} />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
                <Button onClick={() => create.mutate()} disabled={create.isPending || !form.candidateRegion}>
                  {create.isPending ? (
                    <>
                      <Spinner className="size-4" /> Creating &amp; matching…
                    </>
                  ) : (
                    "Create & Match"
                  )}
                </Button>
              </div>
            </>
          )}

          {step === 4 && created && (
            <div className="text-center py-6 space-y-4">
              <span className="flex size-14 items-center justify-center rounded-full bg-success/15 mx-auto">
                <CheckCircle2 className="size-7 text-success" />
              </span>
              <div>
                <p className="font-display text-xl font-semibold">Candidate created</p>
                <p className="text-sm text-muted-foreground mt-1">
                  {created.candidate_name} has been added to the Candidate Database.
                </p>
              </div>

              {created.ai_score != null && (
                <div className="flex items-center justify-center gap-3">
                  <Badge variant={created.ai_above_threshold ? "success" : "destructive"} className="text-sm">
                    AI Score: {created.ai_score}%
                  </Badge>
                  <Badge variant={created.ai_above_threshold ? "success" : "destructive"}>
                    {created.ai_above_threshold ? "Selected – Preliminary" : "Rejected – Preliminary"}
                  </Badge>
                </div>
              )}

              <div className="flex items-center justify-center gap-3 pt-2">
                <Button variant="outline" onClick={resetWizard}>Upload Another</Button>
                <Button onClick={() => navigate(`/submissions/${created.id}`)}>View Candidate Profile</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
