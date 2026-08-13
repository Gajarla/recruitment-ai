import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Briefcase,
  CalendarClock,
  ChevronLeft,
  Download,
  FileText,
  History,
  ListChecks,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Send,
  ShieldQuestion,
  Sparkles,
  Target,
  Trash2,
  UserCircle2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { toast } from "sonner";
import { trackerApi, type AiScoreDetails, type Interview, type InterviewQuestions } from "@/lib/tracker-api";
import { screeningBucket, BucketPill } from "@/components/CandidateDatabaseTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SubmissionDialog } from "@/components/SubmissionDialog";
import { CreateSubmissionForCandidateDialog } from "@/components/CreateSubmissionForCandidateDialog";
import { InterviewQuestionsEditor } from "@/components/InterviewQuestionsEditor";

const INTERVIEW_STATUSES = ["Scheduled", "Completed", "Cancelled", "No Show"];
const INTERVIEW_STATUS_TONE: Record<string, "gold" | "success" | "destructive" | "secondary"> = {
  Scheduled: "gold",
  Completed: "success",
  Cancelled: "destructive",
  "No Show": "destructive",
};

/** A "Label:  Value" row, label left / value right — the reference app's Profile Details layout. */
function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border/50 last:border-0 text-sm">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="font-medium text-right truncate">{value ?? "—"}</span>
    </div>
  );
}

/** Circular fit-score ring — pure SVG (no chart library needed for a single value). */
function ScoreGauge({ score, aboveThreshold }: { score: number; aboveThreshold: boolean }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  const color = aboveThreshold ? "var(--success)" : "var(--destructive)";
  return (
    <div className="relative shrink-0 size-28">
      <svg viewBox="0 0 100 100" className="size-28 -rotate-90">
        <circle cx="50" cy="50" r={radius} fill="none" stroke="var(--border)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-display text-2xl font-bold tabular-nums">{score}%</span>
      </div>
    </div>
  );
}

export default function SubmissionDetail() {
  const { id } = useParams<{ id: string }>();
  const submissionId = Number(id);
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [creatingSubmission, setCreatingSubmission] = useState(false);
  const [tab, setTab] = useState<"scorecard" | "history">("scorecard");
  const [downloadingSailotechResume, setDownloadingSailotechResume] = useState(false);

  // A plain <a href download> gives zero feedback while the server is still generating the file —
  // fine for the fast downloads (raw resume file, AI Score Report), but the Sailotech Resume's
  // first-time AI reformatting pass can take up to ~30s, which reads as "stuck" with no spinner at
  // all. Fetch it as a blob instead so we can show a loading state for the duration of that call.
  async function downloadSailotechResume() {
    if (!submission) return;
    setDownloadingSailotechResume(true);
    try {
      const res = await fetch(trackerApi.brandedResumeUrl(submission.id));
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Couldn't generate the Sailotech Resume. Please try again.");
      }
      const blob = await res.blob();
      const filename = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `${submission.candidate_name}_Sailotech.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDownloadingSailotechResume(false);
    }
  }

  const { data: submission, isLoading } = useQuery({
    queryKey: ["submissions", submissionId],
    queryFn: () => trackerApi.submission(submissionId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["submissions"] });
    queryClient.invalidateQueries({ queryKey: ["submissions", submissionId] });
  };

  const remove = useMutation({
    mutationFn: () => trackerApi.deleteSubmission(submissionId),
    onSuccess: () => {
      toast.success("Submission deleted");
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      navigate("/candidates");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rescore = useMutation({
    mutationFn: () => trackerApi.rescoreSubmission(submissionId),
    onSuccess: () => {
      toast.success("Match re-run — score updated");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const override = useMutation({
    mutationFn: (aboveThreshold: boolean) => trackerApi.overrideSubmissionDecision(submissionId, aboveThreshold),
    onSuccess: (_data, aboveThreshold) => {
      toast.success(`Decision overridden to ${aboveThreshold ? "Selected" : "Rejected"}`);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const generateQuestions = useMutation({
    mutationFn: () => trackerApi.generateInterviewQuestions(submissionId),
    onSuccess: () => {
      toast.success("Interview questions generated");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const refineQuestions = useMutation({
    mutationFn: (instruction: string) => trackerApi.refineInterviewQuestions(submissionId, instruction),
    onSuccess: () => {
      toast.success("Questions updated");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const saveQuestions = useMutation({
    mutationFn: (questions: InterviewQuestions) => trackerApi.saveInterviewQuestions(submissionId, questions),
    onSuccess: () => {
      toast.success("Question list saved");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const parsedQuestions: InterviewQuestions | null = useMemo(() => {
    if (!submission?.interview_questions) return null;
    try {
      return JSON.parse(submission.interview_questions) as InterviewQuestions;
    } catch {
      return null;
    }
  }, [submission?.interview_questions]);

  // A local, editable working copy of the question set — re-synced from the server whenever a
  // fresh generate/regenerate/refine actually changes submission.interview_questions, but not on
  // every render, so in-progress hand-edits aren't clobbered by e.g. an unrelated query refetch.
  const [editableQuestions, setEditableQuestions] = useState<InterviewQuestions | null>(null);
  useEffect(() => {
    setEditableQuestions(parsedQuestions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submission?.interview_questions]);

  const aiDetails: AiScoreDetails | null = useMemo(() => {
    if (!submission?.ai_details) return null;
    try {
      return JSON.parse(submission.ai_details) as AiScoreDetails;
    } catch {
      return null;
    }
  }, [submission?.ai_details]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!submission) {
    return (
      <div className="space-y-4">
        <Button variant="outline" onClick={() => navigate("/candidates")}><ChevronLeft className="size-4" /> Back to Candidates</Button>
        <p className="text-sm text-muted-foreground">Submission not found, or not in your region.</p>
      </div>
    );
  }

  const skills = submission.skills?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const certifications = submission.certifications?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  // The branded export is only ever a template FILLED WITH this candidate's own fields — it never
  // reuses another candidate's content. But when none of those fields are populated yet (no resume
  // ever uploaded, no manual entry), the output is mostly empty boilerplate, which can *look*
  // identical to another equally-sparse candidate's export. Surfacing that here so it reads as "add
  // more profile data" rather than "the export is broken."
  const hasRichProfile = !!(submission.resume_text || submission.current_employer || submission.total_experience || skills.length || certifications.length);
  const bucket = screeningBucket(submission);

  return (
    <div className="space-y-6">
      <button
        onClick={() => navigate("/candidates")}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" /> Back to list
      </button>

      {/* Header — identity + every download/edit/delete action lives here, at the top. */}
      <Card className="border-t-4 border-t-gold overflow-hidden">
        <CardContent className="pt-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-start gap-4 min-w-0">
              <span className="flex size-14 items-center justify-center rounded-full bg-gold/15 text-gold shrink-0">
                <UserCircle2 className="size-8" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight break-words">{submission.candidate_name}</h1>
                  {submission.ai_score != null && (
                    <span className="inline-flex items-center rounded-md bg-[#241d0f] px-2 py-0.5 text-xs font-medium text-white">matched</span>
                  )}
                </div>
                <div className="mt-1.5 space-y-0.5 text-sm text-muted-foreground">
                  {submission.email && (
                    <p className="flex items-center gap-1.5"><Mail className="size-3.5" /> {submission.email}</p>
                  )}
                  {submission.phone && (
                    <p className="flex items-center gap-1.5"><Phone className="size-3.5" /> {submission.phone}</p>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-col items-end gap-2 shrink-0">
              {bucket ? <BucketPill bucket={bucket} /> : <Badge variant="secondary" className="text-sm px-2.5 py-1">{submission.status}</Badge>}
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {submission.has_resume_file && (
                  <Button asChild variant="outline" size="sm">
                    <a href={trackerApi.resumeFileUrl(submission.id)} download>
                      <Download className="size-3.5" /> Resume
                    </a>
                  </Button>
                )}
                {submission.ai_score != null && (
                  <Button asChild variant="outline" size="sm">
                    <a href={trackerApi.aiScoreReportUrl(submission.id)} download>
                      <FileText className="size-3.5" /> AI Score Report
                    </a>
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={downloadSailotechResume}
                  disabled={downloadingSailotechResume}
                  title={hasRichProfile ? undefined : "No resume text or profile fields on record yet — this export will mostly be an empty template. Add a resume or fill in Skills/Experience for a fuller export."}
                >
                  {downloadingSailotechResume ? <Spinner className="size-3.5" /> : <Award className="size-3.5" />}
                  {downloadingSailotechResume ? "Generating…" : "Sailotech Resume"}
                  {!downloadingSailotechResume && !hasRichProfile && <span className="inline-block size-1.5 rounded-full bg-destructive" aria-hidden="true" />}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="size-3.5" /> Edit Profile
                </Button>
                <Button variant="gold" size="sm" onClick={() => setCreatingSubmission(true)}>
                  <Send className="size-3.5" /> Create Submission
                </Button>
                {submission.position_id && (
                  <Button variant="gold" size="sm" onClick={() => rescore.mutate()} disabled={rescore.isPending}>
                    {rescore.isPending ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />} Re-run Match
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="icon"
                  className="text-destructive hover:text-destructive"
                  onClick={() => window.confirm("Delete this submission?") && remove.mutate()}
                  disabled={remove.isPending}
                  aria-label="Delete submission"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left column — structured fields + extracted resume profile */}
        <div className="lg:col-span-1 space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="font-display text-base flex items-center gap-2">
                <Briefcase className="size-4 text-gold" /> Profile Details
              </CardTitle>
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-3.5" /> Edit
              </Button>
            </CardHeader>
            <CardContent className="space-y-1">
              <Fact label="Status" value={submission.status} />
              <Fact label="Location" value={submission.current_location} />
              <Fact label="Work Auth" value={submission.work_authorization} />
              <Fact label="Availability" value={submission.availability_notice} />
              <Fact label="Vendor" value={submission.source_vendor} />
              <Fact label="Recruiter" value={submission.recruiter_owner} />
              <Fact
                label="Resource Rate"
                value={submission.resource_rate_hr != null ? `${submission.currency} ${submission.resource_rate_hr}/hr` : null}
              />
              <Fact label="Position" value={submission.position?.position} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-display text-base flex items-center gap-2">
                <Sparkles className="size-4 text-gold" /> Extracted Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              <Fact label="Current Employer" value={submission.current_employer} />
              <Fact label="Total Experience" value={submission.total_experience} />
              <Fact label="Education" value={submission.education} />
              {skills.length > 0 && (
                <div className="pt-2">
                  <p className="text-eyebrow mb-1.5">Skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {skills.map((skill) => (
                      <span key={skill} className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">{skill}</span>
                    ))}
                  </div>
                </div>
              )}
              {certifications.length > 0 && (
                <div className="pt-2">
                  <p className="text-eyebrow mb-1.5">Certifications</p>
                  <div className="flex flex-wrap gap-1.5">
                    {certifications.map((cert) => (
                      <span key={cert} className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 text-blue-700 px-2.5 py-0.5 text-xs font-medium">{cert}</span>
                    ))}
                  </div>
                </div>
              )}
              {submission.comments && (
                <div className="pt-2">
                  <p className="text-eyebrow mb-1.5">Comments</p>
                  <p className="text-sm whitespace-pre-wrap">{submission.comments}</p>
                </div>
              )}
              {submission.resume_text && (
                <div className="pt-2">
                  <p className="text-eyebrow mb-1.5">Full Extracted Text</p>
                  <div className="rounded-lg border border-border/70 bg-muted/30 p-3 max-h-64 overflow-y-auto text-xs whitespace-pre-wrap">
                    {submission.resume_text}
                  </div>
                </div>
              )}
              {!hasRichProfile && (
                <p className="text-xs text-muted-foreground italic pt-1">No resume or profile fields extracted yet.</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right column — AI scorecard / status history tabs, plus interview tools below */}
        <div className="lg:col-span-2 space-y-6">
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList>
              <TabsTrigger value="scorecard"><Target className="size-3.5" /> Scorecard</TabsTrigger>
              <TabsTrigger value="history"><History className="size-3.5" /> Status History</TabsTrigger>
            </TabsList>

            <div className="mt-4 space-y-6">
              <TabsContent value="scorecard" className="m-0 space-y-6">
                {submission.ai_score != null ? (
                  <>
                    <Card>
                      <CardHeader>
                        <CardTitle className="font-display text-base flex items-center gap-2">
                          <Sparkles className="size-4 text-gold" /> AI Recommendation
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="flex items-start gap-5 flex-wrap sm:flex-nowrap">
                          <ScoreGauge score={submission.ai_score} aboveThreshold={!!submission.ai_above_threshold} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-muted-foreground mb-1.5">
                              {submission.position ? `Scored against ${submission.position.position}` : "Not linked to a position"}
                            </p>
                            <p className="text-sm text-muted-foreground">{submission.ai_reasoning}</p>
                            {submission.ai_scored_at && (
                              <p className="text-xs text-muted-foreground/70 mt-2">
                                Scored {new Date(submission.ai_scored_at).toLocaleString()} — recalculates automatically when the
                                submission or its position changes.
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 flex-wrap pt-3 border-t border-border/60">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">System Bucket:</span>
                            {bucket && <BucketPill bucket={bucket} />}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {submission.position_id && (
                              <Button variant="outline" size="sm" onClick={() => rescore.mutate()} disabled={rescore.isPending}>
                                {rescore.isPending ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />} Re-run Match
                              </Button>
                            )}
                            <Button asChild variant="outline" size="sm">
                              <a href={trackerApi.aiScoreReportUrl(submission.id)} download>
                                <FileText className="size-3.5" /> Match Report
                              </a>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => override.mutate(!submission.ai_above_threshold)}
                              disabled={override.isPending}
                            >
                              {override.isPending ? <Spinner className="size-3.5" /> : <ShieldQuestion className="size-3.5" />} Override Decision
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>

                    {aiDetails && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <Card>
                            <CardContent className="pt-6">
                              <p className="text-sm font-semibold text-success mb-2">Strengths</p>
                              <ul className="space-y-1.5 text-sm list-disc list-inside">
                                {aiDetails.strengths.map((s, i) => <li key={i} className="leading-relaxed">{s}</li>)}
                              </ul>
                            </CardContent>
                          </Card>
                          <Card>
                            <CardContent className="pt-6">
                              <p className="text-sm font-semibold text-destructive mb-2">Gaps</p>
                              <ul className="space-y-1.5 text-sm list-disc list-inside">
                                {aiDetails.gaps.map((g, i) => <li key={i} className="leading-relaxed">{g}</li>)}
                              </ul>
                            </CardContent>
                          </Card>
                        </div>

                        <Card>
                          <CardHeader>
                            <CardTitle className="font-display text-base">Scoring Breakdown</CardTitle>
                          </CardHeader>
                          <CardContent className="pt-0">
                            <div className="overflow-x-auto">
                              <table className="w-full text-sm">
                                <thead>
                                  <tr className="text-left text-eyebrow border-b border-border/60">
                                    <th className="pb-2 pr-4 font-semibold">Component</th>
                                    <th className="pb-2 pr-4 font-semibold">Score</th>
                                    <th className="pb-2 pr-4 font-semibold">Weight</th>
                                    <th className="pb-2 font-semibold">Evidence / Explanation</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(
                                    [
                                      ["Mandatory Skills Match", "mandatorySkills"],
                                      ["Preferred Skills Match", "preferredSkills"],
                                      ["Experience & Education", "experienceEducation"],
                                      ["Domain Expertise", "domainExpertise"],
                                    ] as const
                                  ).map(([label, key]) => (
                                    <tr key={key} className="border-b border-border/40 last:border-0 align-top">
                                      <td className="py-2.5 pr-4 font-medium whitespace-nowrap">{label}</td>
                                      <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{aiDetails.breakdown[key].score}/100</td>
                                      <td className="py-2.5 pr-4 text-muted-foreground whitespace-nowrap">{aiDetails.weights[key]}%</td>
                                      <td className="py-2.5 text-muted-foreground">{aiDetails.breakdown[key].evidence}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </CardContent>
                        </Card>
                      </>
                    )}
                  </>
                ) : (
                  <Card>
                    <CardContent className="pt-6 text-center py-10">
                      <p className="text-sm text-muted-foreground">
                        {submission.position_id
                          ? "This candidate hasn't been AI-scored yet."
                          : "Link this candidate to a position to run AI matching."}
                      </p>
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="font-display text-base flex items-center gap-2">
                      <ListChecks className="size-4 text-gold" /> Interview Questions
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {!submission.position_id ? (
                      <p className="text-sm text-muted-foreground">
                        Link this submission to a position first — questions are tailored against a specific role.
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center gap-3">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => generateQuestions.mutate()}
                            disabled={generateQuestions.isPending}
                          >
                            {generateQuestions.isPending ? (
                              <><Spinner className="size-3.5" /> Generating…</>
                            ) : parsedQuestions ? (
                              <><RefreshCw className="size-3.5" /> Regenerate</>
                            ) : (
                              <><Sparkles className="size-3.5" /> Generate Interview Questions</>
                            )}
                          </Button>
                          {generateQuestions.isPending && (
                            <p className="text-xs text-muted-foreground">
                              Writing ~12 tailored questions usually takes 30–90 seconds — this isn't stuck.
                            </p>
                          )}
                        </div>
                        {editableQuestions && (
                          <InterviewQuestionsEditor
                            questions={editableQuestions}
                            onQuestionsChange={setEditableQuestions}
                            onSave={() => saveQuestions.mutate(editableQuestions)}
                            saving={saveQuestions.isPending}
                            onRefine={(instruction) => refineQuestions.mutate(instruction)}
                            refining={refineQuestions.isPending}
                          />
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>

                <InterviewSchedule submissionId={submissionId} />
              </TabsContent>

              <TabsContent value="history" className="m-0">
                <StatusHistory submissionId={submissionId} />
              </TabsContent>
            </div>
          </Tabs>

          {!submission.has_resume_file && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <FileText className="size-3.5" />
              {hasRichProfile
                ? "No original resume file on record — the Sailotech Resume export above is still available, built from the structured profile fields."
                : "No resume file and no profile fields filled in yet — edit this candidate to add skills, experience, or a resume before exporting a meaningful Sailotech Resume."}
            </p>
          )}
        </div>
      </div>

      {editing && <SubmissionDialog submission={submission} isNew={false} onClose={() => { setEditing(false); invalidate(); }} />}
      {creatingSubmission && (
        <CreateSubmissionForCandidateDialog
          source={submission}
          onClose={() => setCreatingSubmission(false)}
          onCreated={(created) => {
            setCreatingSubmission(false);
            invalidate();
            navigate(`/submissions/${created.id}`);
          }}
        />
      )}
    </div>
  );
}

function InterviewSchedule({ submissionId }: { submissionId: number }) {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [round, setRound] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [interviewers, setInterviewers] = useState("");

  const { data: interviews, isLoading } = useQuery({
    queryKey: ["interviews", "submission", submissionId],
    queryFn: () => trackerApi.interviewsForSubmission(submissionId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["interviews", "submission", submissionId] });

  const create = useMutation({
    mutationFn: () =>
      trackerApi.createInterview({
        submissionId,
        round,
        scheduledAt: scheduledAt || null,
        interviewers: interviewers || null,
      }),
    onSuccess: () => {
      toast.success("Interview scheduled");
      setAdding(false);
      setRound("");
      setScheduledAt("");
      setInterviewers("");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => trackerApi.updateInterview(id, { status }),
    onSuccess: invalidate,
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => trackerApi.deleteInterview(id),
    onSuccess: () => {
      toast.success("Interview removed");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="font-display text-base flex items-center gap-2">
          <CalendarClock className="size-4 text-gold" /> Interview Schedule
        </CardTitle>
        <Button variant="outline" size="sm" onClick={() => setAdding((a) => !a)}>
          <Plus className="size-3.5" /> Schedule Round
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {adding && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg border border-border/70 bg-muted/30">
            <Input placeholder="Round (e.g. Technical L1)" value={round} onChange={(e) => setRound(e.target.value)} />
            <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            <Input placeholder="Interviewer(s)" value={interviewers} onChange={(e) => setInterviewers(e.target.value)} />
            <div className="sm:col-span-3">
              <Button size="sm" onClick={() => create.mutate()} disabled={create.isPending || !round.trim()}>
                Save
              </Button>
            </div>
          </div>
        )}
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : !interviews || interviews.length === 0 ? (
          <p className="text-sm text-muted-foreground">No interview rounds scheduled yet.</p>
        ) : (
          <div className="space-y-2">
            {interviews.map((iv: Interview) => (
              <div key={iv.id} className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/60 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{iv.round}</p>
                  <p className="text-xs text-muted-foreground">
                    {iv.scheduled_at ? new Date(iv.scheduled_at).toLocaleString() : "No date set"}
                    {iv.interviewers ? ` · ${iv.interviewers}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Select value={iv.status} onValueChange={(status) => updateStatus.mutate({ id: iv.id, status })}>
                    <SelectTrigger className="w-32 h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INTERVIEW_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Badge variant={INTERVIEW_STATUS_TONE[iv.status] ?? "secondary"}>{iv.status}</Badge>
                  <button
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => window.confirm("Remove this interview round?") && remove.mutate(iv.id)}
                    aria-label="Delete"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function StatusHistory({ submissionId }: { submissionId: number }) {
  const { data: history, isLoading } = useQuery({
    queryKey: ["submissions", submissionId, "history"],
    queryFn: () => trackerApi.submissionHistory(submissionId),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-display text-base flex items-center gap-2">
          <History className="size-4 text-gold" /> Status History
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : !history || history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No status changes recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-eyebrow border-b border-border/60">
                  <th className="pb-2 pr-4 font-semibold">From</th>
                  <th className="pb-2 pr-4 font-semibold">To</th>
                  <th className="pb-2 pr-4 font-semibold">Changed By</th>
                  <th className="pb-2 font-semibold">When</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => {
                  let from = "—";
                  let to = "—";
                  try {
                    const parsed = JSON.parse(entry.details ?? "{}") as { from?: string; to?: string };
                    from = parsed.from || "—";
                    to = parsed.to || "—";
                  } catch {
                    // leave the em dashes if details wasn't the expected JSON shape
                  }
                  return (
                    <tr key={entry.id} className="border-b border-border/40 last:border-0">
                      <td className="py-2.5 pr-4 text-muted-foreground whitespace-nowrap">{from}</td>
                      <td className="py-2.5 pr-4 font-medium whitespace-nowrap">{to}</td>
                      <td className="py-2.5 pr-4 text-muted-foreground whitespace-nowrap">{entry.user_email ?? "System"}</td>
                      <td className="py-2.5 text-muted-foreground whitespace-nowrap">{new Date(entry.created_at).toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
