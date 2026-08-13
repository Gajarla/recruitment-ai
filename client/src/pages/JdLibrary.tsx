import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  Clock3,
  FileCheck2,
  FileText,
  Filter,
  History,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import { toast } from "sonner";
import { trackerApi, type AuditLogEntry, type InterviewQuestions, type JdLibraryEntry } from "@/lib/tracker-api";
import { useAuth } from "@/contexts/AuthContext";
import { isHrOrAdmin } from "@/lib/auth-api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InterviewQuestionsEditor } from "@/components/InterviewQuestionsEditor";

const EMPLOYMENT_TYPES = ["Full-time", "Contract-to-hire", "Contract", "Part-time"];
const STATUS_FILTERS = ["All", "Draft", "published"] as const;

function splitTags(value: string | null | undefined): string[] {
  return value?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
}

/** Everything a "Create Job Description" flow can produce, regardless of which of the three tabs
 *  (Paste Text / Upload Document / Manual Fields) built it — a single shared shape keeps the create
 *  mutation and its payload builder in one place instead of three near-duplicates. */
type CreatePayload = {
  title: string;
  positionId: number | null;
  jdText?: string | null;
  roleType?: string | null;
  businessArea?: string | null;
  employmentType?: string | null;
  minYearsExperience?: number | null;
  threshold?: number | null;
  education?: string | null;
  mandatorySkills?: string | null;
  preferredSkills?: string | null;
};

export default function JdLibrary() {
  const { user } = useAuth();
  const isHr = isHrOrAdmin(user?.role);
  const queryClient = useQueryClient();
  const search = useSearch();
  const prefillPositionId = useMemo(() => {
    const raw = new URLSearchParams(search).get("positionId");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  }, [search]);
  const [mode, setMode] = useState<"list" | "create" | number>(prefillPositionId ? "create" : "list");

  const { data: entries, isLoading } = useQuery({ queryKey: ["jd-library"], queryFn: trackerApi.jdLibrary });
  // Only fetched when arriving via a Position's "Create JD" button — feeds CreateJdView's prefill.
  const { data: prefillPositionData } = useQuery({
    queryKey: ["positions", prefillPositionId],
    queryFn: () => trackerApi.position(prefillPositionId!),
    enabled: prefillPositionId != null,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["jd-library"] });

  // Interview questions generate automatically the moment a JD is created — no button, no click.
  // Fired here (not inside the detail view) so it starts immediately on creation regardless of
  // which tab the recruiter ends up looking at, and survives them switching tabs while it runs.
  const [autoGeneratingId, setAutoGeneratingId] = useState<number | null>(null);
  const autoGenerate = useMutation({
    mutationFn: (id: number) => trackerApi.generateJdInterviewQuestions(id),
    onSuccess: (_data, id) => {
      toast.success("Interview questions generated automatically");
      queryClient.invalidateQueries({ queryKey: ["jd-library", id] });
    },
    onError: (err: Error) => toast.error(`Auto-generating interview questions failed: ${err.message}`),
    onSettled: () => setAutoGeneratingId(null),
  });

  if (mode === "create") {
    // CreateJdView seeds its form fields from prefillPosition once, at mount (via useState
    // initializers) — so if we came from a Position's "Create JD" button, wait for that
    // position's own fetch to resolve before mounting it, rather than mounting empty and
    // having the prefill arrive "too late" to seed anything.
    if (prefillPositionId != null && !prefillPositionData) {
      return (
        <div className="space-y-6">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-96 w-full" />
        </div>
      );
    }
    return (
      <CreateJdView
        onCancel={() => setMode("list")}
        onCreated={(created) => {
          invalidate();
          setMode(created.id);
          if (created.jd_text) {
            setAutoGeneratingId(created.id);
            autoGenerate.mutate(created.id);
          }
        }}
        prefillPosition={
          prefillPositionData
            ? { id: prefillPositionData.id, title: prefillPositionData.position, jdText: prefillPositionData.jd_text }
            : undefined
        }
      />
    );
  }
  if (typeof mode === "number") {
    return (
      <JdDetailView
        id={mode}
        isHr={isHr}
        onBack={() => setMode("list")}
        onChanged={invalidate}
        onDeleted={() => { invalidate(); setMode("list"); }}
        autoGeneratingQuestions={autoGeneratingId === mode}
      />
    );
  }

  return (
    <JdLibraryList
      entries={entries}
      isLoading={isLoading}
      isHr={isHr}
      onCreate={() => setMode("create")}
      onOpen={(id) => setMode(id)}
    />
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "published") {
    return <span className="inline-flex items-center rounded-md bg-[#241d0f] px-2 py-0.5 text-xs font-medium text-white">published</span>;
  }
  return <Badge variant="secondary">{status}</Badge>;
}

function JdLibraryList({
  entries,
  isLoading,
  isHr,
  onCreate,
  onOpen,
}: {
  entries: JdLibraryEntry[] | undefined;
  isLoading: boolean;
  isHr: boolean;
  onCreate: () => void;
  onOpen: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>("All");
  const [showFilter, setShowFilter] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (entries ?? []).filter((e) => {
      const matchesQuery = !q || e.title.toLowerCase().includes(q) || e.jd_code.toLowerCase().includes(q) || (e.position?.position ?? "").toLowerCase().includes(q);
      const matchesStatus = statusFilter === "All" || e.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [entries, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Job Descriptions</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage standard profiles and screening criteria.</p>
        </div>
        {isHr && (
          <Button onClick={onCreate}>
            <Plus className="size-4" /> Create JD
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-display text-base font-semibold mr-auto">JD Library</p>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search job descriptions…"
                className="pl-8 w-56"
              />
            </div>
            <Button variant="outline" size="icon" onClick={() => setShowFilter((v) => !v)} aria-label="Filter by status">
              <Filter className="size-4" />
            </Button>
          </div>
          {showFilter && (
            <div className="flex items-center gap-1.5">
              {STATUS_FILTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    statusFilter === s ? "border-gold bg-gold/10 text-gold-foreground" : "border-border/70 text-muted-foreground hover:border-gold/40"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              {entries && entries.length > 0
                ? "No job descriptions match your search."
                : `No Job Descriptions found.${isHr ? ' Click "Create JD" to add one.' : ""}`}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>JD Code</TableHead>
                    <TableHead>Title &amp; Position</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Version</TableHead>
                    <TableHead>Threshold</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((e) => (
                    <TableRow key={e.id} onClick={() => onOpen(e.id)} className="cursor-pointer">
                      <TableCell className="font-medium whitespace-nowrap">{e.jd_code}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <p className="font-medium text-gold">{e.title}</p>
                        <p className="text-xs text-muted-foreground">For: {e.position?.position || "Unknown Position"}</p>
                      </TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{e.employment_type || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="rounded-full">{e.version}</Badge>
                      </TableCell>
                      <TableCell>{e.threshold != null ? `${e.threshold}%` : "—"}</TableCell>
                      <TableCell>
                        <StatusBadge status={e.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Shared "Position" + "JD Title" header fields that sit above every tab's mode-specific content. */
function PositionAndTitleFields({
  positionId,
  onPositionChange,
  jdTitle,
  onTitleChange,
}: {
  positionId: number | null;
  onPositionChange: (id: number | null) => void;
  jdTitle: string;
  onTitleChange: (v: string) => void;
}) {
  const { data: positions } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <Label className="mb-1.5">Position</Label>
        <Select value={positionId != null ? String(positionId) : undefined} onValueChange={(v) => onPositionChange(Number(v))}>
          <SelectTrigger className="w-full"><SelectValue placeholder="Select a position" /></SelectTrigger>
          <SelectContent>{(positions ?? []).map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.position}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div>
        <Label className="mb-1.5">JD Title</Label>
        <Input value={jdTitle} onChange={(e) => onTitleChange(e.target.value)} placeholder="e.g. Senior Program Manager" />
      </div>
    </div>
  );
}

function CreateJdView({
  onCancel,
  onCreated,
  prefillPosition,
}: {
  onCancel: () => void;
  onCreated: (entry: JdLibraryEntry) => void;
  /** Set when arriving via a Position's "Create JD" button — pre-selects that position and, if the
   *  position already has JD text attached (e.g. from an earlier upload or a data backfill),
   *  pre-fills the Paste Text tab with it so the recruiter doesn't have to re-paste the same text. */
  prefillPosition?: { id: number; title: string; jdText: string | null };
}) {
  const [tab, setTab] = useState<"paste" | "upload" | "manual">("paste");
  const [positionId, setPositionId] = useState<number | null>(prefillPosition?.id ?? null);
  const [jdTitle, setJdTitle] = useState(prefillPosition?.title ?? "");

  // Paste Text tab
  const [pastedText, setPastedText] = useState(prefillPosition?.jdText ?? "");

  // Upload Document tab
  const [uploadedText, setUploadedText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Shared AI-extracted criteria — populated by either the Paste Text or Upload Document tab,
  // and editable afterward regardless of which tab produced them (matches the Content &
  // Requirements page, where these same fields stay editable post-creation).
  const [roleType, setRoleType] = useState("");
  const [businessArea, setBusinessArea] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [minYearsExperience, setMinYearsExperience] = useState("");
  const [education, setEducation] = useState("");
  const [mandatorySkills, setMandatorySkills] = useState("");
  const [preferredSkills, setPreferredSkills] = useState("");
  const { data: scoringConfig } = useQuery({ queryKey: ["scoring-config"], queryFn: trackerApi.scoringConfig });
  const [threshold, setThreshold] = useState("");
  useEffect(() => {
    if (scoringConfig && !threshold) setThreshold(String(scoringConfig.global_threshold));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoringConfig]);

  const applyCriteria = (result: { suggested: { title: string | null; mandatorySkills: string | null; preferredSkills: string | null; education: string | null } }) => {
    setMandatorySkills(result.suggested.mandatorySkills || "");
    setPreferredSkills(result.suggested.preferredSkills || "");
    setEducation(result.suggested.education || "");
    if (!jdTitle) setJdTitle(result.suggested.title || "");
  };

  const extract = useMutation({
    mutationFn: (file: File) => trackerApi.extractJdLibraryDoc(file),
    onSuccess: (result) => {
      setUploadedText(result.jdText);
      setUploadedFileName("Extracted");
      applyCriteria(result);
      toast.success("Document parsed — review before creating");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const extractFromText = useMutation({
    mutationFn: () => trackerApi.extractJdLibraryText(pastedText),
    onSuccess: (result) => {
      applyCriteria(result);
      toast.success("Key criteria extracted — review before creating");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const create = useMutation({
    mutationFn: (payload: CreatePayload) => trackerApi.createJdLibraryEntry(payload),
    onSuccess: (created) => {
      toast.success("Job description created");
      onCreated(created);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const canSubmit =
    jdTitle.trim().length > 0 &&
    (tab === "paste" ? pastedText.trim().length > 0 : tab === "upload" ? uploadedText.trim().length > 0 : true);

  function submit() {
    const base: CreatePayload = {
      title: jdTitle.trim(),
      positionId,
      roleType: roleType || null,
      businessArea: businessArea || null,
      education: education || null,
      mandatorySkills: mandatorySkills || null,
      preferredSkills: preferredSkills || null,
    };
    if (tab === "paste") {
      create.mutate({ ...base, jdText: pastedText });
    } else if (tab === "upload") {
      create.mutate({ ...base, jdText: uploadedText });
    } else {
      create.mutate({
        ...base,
        employmentType: employmentType || null,
        minYearsExperience: minYearsExperience ? Number(minYearsExperience) : null,
        threshold: threshold ? Number(threshold) : null,
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Button variant="ghost" size="sm" onClick={onCancel} className="-ml-2 mb-2">
          <ChevronLeft className="size-4" /> Back
        </Button>
        <h1 className="font-display text-3xl font-bold tracking-tight">Create Job Description</h1>
        <p className="text-sm text-muted-foreground mt-1">Paste JD text, upload a Word document, or fill in the fields manually.</p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="paste"><FileText className="size-3.5" /> Paste Text</TabsTrigger>
          <TabsTrigger value="upload"><Upload className="size-3.5" /> Upload Document</TabsTrigger>
          <TabsTrigger value="manual"><Sparkles className="size-3.5" /> Manual Fields</TabsTrigger>
        </TabsList>

        <Card className="mt-4">
          <CardContent className="pt-6 space-y-5">
            <TabsContent value="paste" className="space-y-5 m-0">
              <PositionAndTitleFields positionId={positionId} onPositionChange={setPositionId} jdTitle={jdTitle} onTitleChange={setJdTitle} />
              <div>
                <Label className="mb-1.5">Job Description Text <span className="text-muted-foreground font-normal">(paste from Word, PDF, or any source)</span></Label>
                <Textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={"Paste the full job description here…\n\nRole Overview:\n…\n\nResponsibilities:\n…\n\nRequired Skills:\n…"}
                  className="min-h-64 font-mono text-sm"
                />
                <p className="text-xs text-muted-foreground mt-1.5">The AI matching engine will use this text to evaluate candidates against this JD.</p>
              </div>

              <div className="rounded-lg border border-gold/30 bg-gold/5 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex gap-3">
                    <Sparkles className="size-4 text-gold shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium">AI Extraction</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Pull mandatory/preferred skills and education straight out of the text above — still fully
                        editable afterward on the Content &amp; Requirements tab.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    disabled={extractFromText.isPending || pastedText.trim().length < 30}
                    onClick={() => extractFromText.mutate()}
                  >
                    {extractFromText.isPending ? (
                      <>
                        <Spinner className="size-4" /> Extracting…
                      </>
                    ) : (
                      "Extract Key Criteria"
                    )}
                  </Button>
                </div>
                {(mandatorySkills || preferredSkills) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1 border-t border-gold/20">
                    {mandatorySkills && (
                      <div>
                        <p className="text-eyebrow mb-1.5">Mandatory Skills (extracted)</p>
                        <div className="flex flex-wrap gap-1.5">{splitTags(mandatorySkills).map((s) => <SkillTag key={s} label={s} tone="mandatory" />)}</div>
                      </div>
                    )}
                    {preferredSkills && (
                      <div>
                        <p className="text-eyebrow mb-1.5">Preferred Skills (extracted)</p>
                        <div className="flex flex-wrap gap-1.5">{splitTags(preferredSkills).map((s) => <SkillTag key={s} label={s} tone="preferred" />)}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border/60">
                <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Sparkles className="size-3.5 text-gold" /> Text will be used by the AI model for candidate matching</p>
                <div className="flex items-center gap-2">
                  <Button variant="outline" onClick={onCancel}>Cancel</Button>
                  <Button onClick={submit} disabled={!canSubmit || create.isPending}>
                    {create.isPending ? <Spinner className="size-4" /> : "Create Draft"}
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="upload" className="space-y-5 m-0">
              <PositionAndTitleFields positionId={positionId} onPositionChange={setPositionId} jdTitle={jdTitle} onTitleChange={setJdTitle} />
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
                className="w-full flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-input hover:border-primary/40 hover:bg-accent/50 transition-colors py-10 text-sm text-muted-foreground disabled:opacity-60"
              >
                {extract.isPending ? (
                  <>
                    <Spinner className="size-6" />
                    <span className="font-medium text-foreground">Reading document and extracting key criteria…</span>
                  </>
                ) : uploadedFileName ? (
                  <>
                    <FileCheck2 className="size-6 text-success" />
                    <span className="font-medium text-foreground">Document extracted — click to replace</span>
                  </>
                ) : (
                  <>
                    <Upload className="size-6 text-gold" />
                    <span className="font-medium text-foreground">Drop your document here</span>
                    <span>or click to browse files</span>
                    <span className="flex items-center gap-3 text-xs mt-1">
                      <span className="flex items-center gap-1"><FileText className="size-3.5" /> Word (.docx, .doc)</span>
                      <span className="flex items-center gap-1"><FileText className="size-3.5" /> PDF</span>
                      <span>Max 1 MB</span>
                    </span>
                  </>
                )}
              </button>
              {(mandatorySkills || preferredSkills) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {mandatorySkills && (
                    <div>
                      <p className="text-eyebrow mb-1.5">Mandatory Skills (extracted)</p>
                      <div className="flex flex-wrap gap-1.5">{splitTags(mandatorySkills).map((s) => <SkillTag key={s} label={s} tone="mandatory" />)}</div>
                    </div>
                  )}
                  {preferredSkills && (
                    <div>
                      <p className="text-eyebrow mb-1.5">Preferred Skills (extracted)</p>
                      <div className="flex flex-wrap gap-1.5">{splitTags(preferredSkills).map((s) => <SkillTag key={s} label={s} tone="preferred" />)}</div>
                    </div>
                  )}
                </div>
              )}
              <div className="rounded-lg border border-gold/30 bg-gold/5 p-4 flex gap-3">
                <Sparkles className="size-4 text-gold shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium">AI Extraction</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    The document text is extracted and mandatory/preferred skills, education, and experience requirements are
                    automatically identified by AI. All data is stored and used for candidate matching.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <Button variant="outline" onClick={onCancel}>Cancel</Button>
                <Button onClick={submit} disabled={!canSubmit || create.isPending}>
                  {create.isPending ? <Spinner className="size-4" /> : "Create & Upload"}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="manual" className="space-y-5 m-0">
              <PositionAndTitleFields positionId={positionId} onPositionChange={setPositionId} jdTitle={jdTitle} onTitleChange={setJdTitle} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="mb-1.5">Role Type</Label>
                  <Input value={roleType} onChange={(e) => setRoleType(e.target.value)} placeholder="e.g. Individual Contributor" />
                </div>
                <div>
                  <Label className="mb-1.5">Business Area</Label>
                  <Input value={businessArea} onChange={(e) => setBusinessArea(e.target.value)} placeholder="e.g. Engineering" />
                </div>
                <div>
                  <Label className="mb-1.5">Employment Type</Label>
                  <Select value={employmentType || undefined} onValueChange={setEmploymentType}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Select type" /></SelectTrigger>
                    <SelectContent>{EMPLOYMENT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5">Min Years Experience</Label>
                  <Input type="number" min={0} value={minYearsExperience} onChange={(e) => setMinYearsExperience(e.target.value)} placeholder="e.g. 5" />
                </div>
                <div className="sm:col-span-2">
                  <Label className="mb-1.5">Education</Label>
                  <Input value={education} onChange={(e) => setEducation(e.target.value)} placeholder="e.g. Bachelor's degree in a related field" />
                </div>
                <div>
                  <Label className="mb-1.5">Mandatory Skills</Label>
                  <Input value={mandatorySkills} onChange={(e) => setMandatorySkills(e.target.value)} placeholder="Comma-separated" />
                </div>
                <div>
                  <Label className="mb-1.5">Preferred Skills</Label>
                  <Input value={preferredSkills} onChange={(e) => setPreferredSkills(e.target.value)} placeholder="Comma-separated" />
                </div>
              </div>
              <div>
                <Label className="mb-1.5">Auto-Selection Threshold (%)</Label>
                <Input type="number" min={0} max={100} value={threshold} onChange={(e) => setThreshold(e.target.value)} className="max-w-40" />
                <p className="text-xs text-muted-foreground mt-1.5">Candidates scoring above this bypass manual review.</p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <Button variant="outline" onClick={onCancel}>Cancel</Button>
                <Button onClick={submit} disabled={!canSubmit || create.isPending}>
                  {create.isPending ? <Spinner className="size-4" /> : "Create Draft"}
                </Button>
              </div>
            </TabsContent>
          </CardContent>
        </Card>
      </Tabs>
    </div>
  );
}

function SkillTag({ label, tone }: { label: string; tone: "mandatory" | "preferred" }) {
  const cls =
    tone === "mandatory"
      ? "bg-red-50 text-red-700 border-red-200"
      : "bg-blue-50 text-blue-700 border-blue-200";
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}

function JdDetailView({
  id,
  isHr,
  onBack,
  onChanged,
  onDeleted,
  autoGeneratingQuestions,
}: {
  id: number;
  isHr: boolean;
  onBack: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  /** True for the few seconds right after this JD was created, while its interview questions are
   *  being generated automatically in the background (no button click involved). */
  autoGeneratingQuestions?: boolean;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"content" | "questions" | "scoring" | "history">("content");
  const { data: entry, isLoading } = useQuery({ queryKey: ["jd-library", id], queryFn: () => trackerApi.jdLibraryEntry(id) });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["jd-library", id] });
    onChanged();
  };

  const remove = useMutation({
    mutationFn: () => trackerApi.deleteJdLibraryEntry(id),
    onSuccess: () => {
      toast.success("JD deleted");
      onDeleted();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="space-y-4">
        <Button variant="outline" onClick={onBack}><ChevronLeft className="size-4" /> Back</Button>
        <p className="text-sm text-muted-foreground">JD not found.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 mb-2">
            <ChevronLeft className="size-4" /> Back
          </Button>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-display text-3xl font-bold tracking-tight">{entry.title}</h1>
            <StatusBadge status={entry.status} />
            <Badge variant="outline" className="rounded-full">{entry.version}</Badge>
          </div>
          <p className="text-sm text-gold font-medium mt-1">{entry.jd_code}</p>
        </div>
        {isHr && (
          <Button
            variant="outline"
            size="icon"
            className="text-destructive hover:text-destructive"
            onClick={() => window.confirm("Delete this JD from the library?") && remove.mutate()}
            disabled={remove.isPending}
            aria-label="Delete JD"
          >
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="content"><FileText className="size-3.5" /> Content &amp; Requirements</TabsTrigger>
          <TabsTrigger value="questions"><ListChecks className="size-3.5" /> Interview Questions</TabsTrigger>
          <TabsTrigger value="scoring"><SlidersHorizontal className="size-3.5" /> Scoring Config</TabsTrigger>
          <TabsTrigger value="history"><History className="size-3.5" /> Version History</TabsTrigger>
        </TabsList>

        <div className="mt-4">
          <TabsContent value="content" className="m-0">
            <ContentTab entry={entry} isHr={isHr} onSaved={invalidate} />
          </TabsContent>
          <TabsContent value="questions" className="m-0">
            <QuestionsTab entry={entry} onGenerated={invalidate} autoGenerating={autoGeneratingQuestions} />
          </TabsContent>
          <TabsContent value="scoring" className="m-0">
            <ScoringTab entry={entry} isHr={isHr} onSaved={invalidate} />
          </TabsContent>
          <TabsContent value="history" className="m-0">
            <HistoryTab id={id} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border/50 last:border-0 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-right">{value ?? "—"}</span>
    </div>
  );
}

function ContentTab({ entry, isHr, onSaved }: { entry: JdLibraryEntry; isHr: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    mandatorySkills: entry.mandatory_skills || "",
    preferredSkills: entry.preferred_skills || "",
    education: entry.education || "",
    minYearsExperience: entry.min_years_experience != null ? String(entry.min_years_experience) : "",
    employmentType: entry.employment_type || "",
    roleType: entry.role_type || "",
    businessArea: entry.business_area || "",
    jdText: entry.jd_text || "",
  });

  useEffect(() => {
    setForm({
      mandatorySkills: entry.mandatory_skills || "",
      preferredSkills: entry.preferred_skills || "",
      education: entry.education || "",
      minYearsExperience: entry.min_years_experience != null ? String(entry.min_years_experience) : "",
      employmentType: entry.employment_type || "",
      roleType: entry.role_type || "",
      businessArea: entry.business_area || "",
      jdText: entry.jd_text || "",
    });
  }, [entry]);

  const save = useMutation({
    mutationFn: () =>
      trackerApi.updateJdLibraryEntry(entry.id, {
        mandatorySkills: form.mandatorySkills || null,
        preferredSkills: form.preferredSkills || null,
        education: form.education || null,
        minYearsExperience: form.minYearsExperience ? Number(form.minYearsExperience) : null,
        employmentType: form.employmentType || null,
        roleType: form.roleType || null,
        businessArea: form.businessArea || null,
        jdText: form.jdText || null,
      }),
    onSuccess: () => {
      toast.success("JD updated");
      setEditing(false);
      onSaved();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const mandatoryTags = splitTags(entry.mandatory_skills);
  const preferredTags = splitTags(entry.preferred_skills);

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between mb-4">
            <p className="font-display text-base font-semibold">Key Criteria</p>
            {isHr && !editing && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-3.5" /> Edit
              </Button>
            )}
          </div>

          {!editing ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <p className="text-eyebrow mb-2">Mandatory Skills</p>
                <div className="flex flex-wrap gap-1.5">
                  {mandatoryTags.length > 0 ? mandatoryTags.map((s) => <SkillTag key={s} label={s} tone="mandatory" />) : <span className="text-sm text-muted-foreground">—</span>}
                </div>
              </div>
              <div>
                <p className="text-eyebrow mb-2">Preferred Skills</p>
                <div className="flex flex-wrap gap-1.5">
                  {preferredTags.length > 0 ? preferredTags.map((s) => <SkillTag key={s} label={s} tone="preferred" />) : <span className="text-sm text-muted-foreground">—</span>}
                </div>
              </div>
              <div>
                <p className="text-eyebrow mb-2">Experience Info</p>
                <Fact label="Min Years" value={entry.min_years_experience != null ? `${entry.min_years_experience} years` : null} />
                <Fact label="Education" value={entry.education} />
                <Fact label="Employment" value={entry.employment_type} />
                <Fact label="Role Type" value={entry.role_type} />
                <Fact label="Business Area" value={entry.business_area} />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label className="mb-1.5">Mandatory Skills (comma-separated)</Label>
                <Textarea value={form.mandatorySkills} onChange={(e) => setForm({ ...form, mandatorySkills: e.target.value })} className="min-h-20" />
              </div>
              <div>
                <Label className="mb-1.5">Preferred Skills (comma-separated)</Label>
                <Textarea value={form.preferredSkills} onChange={(e) => setForm({ ...form, preferredSkills: e.target.value })} className="min-h-20" />
              </div>
              <div>
                <Label className="mb-1.5">Min Years Experience</Label>
                <Input type="number" min={0} value={form.minYearsExperience} onChange={(e) => setForm({ ...form, minYearsExperience: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Education</Label>
                <Input value={form.education} onChange={(e) => setForm({ ...form, education: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Employment Type</Label>
                <Select value={form.employmentType || undefined} onValueChange={(v) => setForm({ ...form, employmentType: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>{EMPLOYMENT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5">Role Type</Label>
                <Input value={form.roleType} onChange={(e) => setForm({ ...form, roleType: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5">Business Area</Label>
                <Input value={form.businessArea} onChange={(e) => setForm({ ...form, businessArea: e.target.value })} />
              </div>
              <div className="md:col-span-2 flex items-center gap-2 pt-2 border-t border-border/60">
                <Button onClick={() => save.mutate()} disabled={save.isPending}>Save changes</Button>
                <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <p className="font-display text-base font-semibold mb-4">Full Description</p>
          {editing ? (
            <Textarea value={form.jdText} onChange={(e) => setForm({ ...form, jdText: e.target.value })} className="min-h-64 font-mono text-sm" />
          ) : entry.jd_text ? (
            <div className="rounded-lg border border-border/70 bg-muted/30 p-4 max-h-96 overflow-y-auto text-sm font-mono whitespace-pre-wrap">
              {entry.jd_text}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No description text on file for this JD.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function QuestionsTab({
  entry,
  onGenerated,
  autoGenerating,
}: {
  entry: JdLibraryEntry;
  onGenerated: () => void;
  /** True right after this JD was created — questions are already being generated automatically
   *  in the background, so this tab shows that in-progress state instead of an idle button. */
  autoGenerating?: boolean;
}) {
  const generate = useMutation({
    mutationFn: () => trackerApi.generateJdInterviewQuestions(entry.id),
    onSuccess: () => {
      toast.success("Interview questions generated");
      onGenerated();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const refine = useMutation({
    mutationFn: (instruction: string) => trackerApi.refineJdInterviewQuestions(entry.id, instruction),
    onSuccess: () => {
      toast.success("Questions updated");
      onGenerated();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const save = useMutation({
    mutationFn: (questions: InterviewQuestions) => trackerApi.saveJdInterviewQuestions(entry.id, questions),
    onSuccess: () => {
      toast.success("Question list saved");
      onGenerated();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const pending = generate.isPending || autoGenerating;

  const parsed: InterviewQuestions | null = useMemo(() => {
    if (!entry.interview_questions) return null;
    try {
      return JSON.parse(entry.interview_questions) as InterviewQuestions;
    } catch {
      return null;
    }
  }, [entry.interview_questions]);

  // A local, editable working copy — re-synced whenever the server's stored question set actually
  // changes (fresh generate/regenerate/refine), but not clobbered by unrelated refetches.
  const [editable, setEditable] = useState<InterviewQuestions | null>(null);
  useEffect(() => {
    setEditable(parsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.interview_questions]);

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        {!entry.jd_text ? (
          <p className="text-sm text-muted-foreground">Add a full description on the Content &amp; Requirements tab first — questions are generated from it.</p>
        ) : (
          <>
            <div className="flex items-center gap-3">
              {pending ? (
                <p className="text-sm font-medium flex items-center gap-1.5"><Spinner className="size-3.5" /> Generating interview questions automatically…</p>
              ) : (
                <Button variant="outline" size="sm" onClick={() => generate.mutate()} disabled={generate.isPending}>
                  {parsed ? (
                    <><RefreshCw className="size-3.5" /> Regenerate</>
                  ) : (
                    <><Sparkles className="size-3.5" /> Generate Interview Questions</>
                  )}
                </Button>
              )}
              {pending && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Clock3 className="size-3.5" /> Usually takes 30–90 seconds — no need to click anything.</p>
              )}
            </div>
            {editable && (
              <InterviewQuestionsEditor
                questions={editable}
                onQuestionsChange={setEditable}
                onSave={() => save.mutate(editable)}
                saving={save.isPending}
                onRefine={(instruction) => refine.mutate(instruction)}
                refining={refine.isPending}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ScoringTab({ entry, isHr, onSaved }: { entry: JdLibraryEntry; isHr: boolean; onSaved: () => void }) {
  const { data: globalConfig } = useQuery({ queryKey: ["scoring-config"], queryFn: trackerApi.scoringConfig });
  const [threshold, setThreshold] = useState(entry.threshold != null ? String(entry.threshold) : "");

  useEffect(() => {
    setThreshold(entry.threshold != null ? String(entry.threshold) : "");
  }, [entry.threshold]);

  const save = useMutation({
    mutationFn: () => trackerApi.updateJdLibraryEntry(entry.id, { threshold: threshold ? Number(threshold) : null }),
    onSuccess: () => {
      toast.success("Threshold updated");
      onSaved();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6 space-y-3">
          <p className="font-display text-base font-semibold">Auto-Selection Threshold</p>
          <p className="text-sm text-muted-foreground">
            Candidates scoring at or above this threshold against this JD bypass manual review. Leave blank to use the
            global default.
          </p>
          <div className="flex items-center gap-3">
            <Input type="number" min={0} max={100} value={threshold} onChange={(e) => setThreshold(e.target.value)} className="w-28" disabled={!isHr} />
            <span className="text-sm text-muted-foreground">%</span>
            {isHr && (
              <Button variant="outline" onClick={() => save.mutate()} disabled={save.isPending}>
                Save
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6 space-y-3">
          <p className="font-display text-base font-semibold">Global Scoring Weights</p>
          <p className="text-sm text-muted-foreground">
            Every JD is scored using the same weighted rubric, configured platform-wide by Admin.
          </p>
          {globalConfig ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Fact label="Mandatory Skills" value={`${globalConfig.mandatory_skills_weight}%`} />
              <Fact label="Preferred Skills" value={`${globalConfig.preferred_skills_weight}%`} />
              <Fact label="Experience & Education" value={`${globalConfig.experience_education_weight}%`} />
              <Fact label="Domain Expertise" value={`${globalConfig.domain_expertise_weight}%`} />
            </div>
          ) : (
            <Skeleton className="h-16 w-full" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function HistoryTab({ id }: { id: number }) {
  const { data: history, isLoading } = useQuery({ queryKey: ["jd-library", id, "history"], queryFn: () => trackerApi.jdLibraryHistory(id) });

  const ACTION_LABELS: Record<string, string> = {
    jd_library_created: "Created",
    jd_library_updated: "Updated",
    jd_library_deleted: "Deleted",
    jd_interview_questions_generated: "Interview questions generated",
  };

  return (
    <Card>
      <CardContent className="pt-6">
        {isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : !history || history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No history recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {history.map((entry: AuditLogEntry) => (
              <div key={entry.id} className="flex items-start justify-between gap-3 py-2.5 border-b border-border/50 last:border-0">
                <div>
                  <p className="text-sm font-medium">{ACTION_LABELS[entry.action] ?? entry.action}</p>
                  <p className="text-xs text-muted-foreground">{entry.user_email ?? "System"} {entry.user_role ? `(${entry.user_role})` : ""}</p>
                </div>
                <p className="text-xs text-muted-foreground whitespace-nowrap">{new Date(entry.created_at).toLocaleString()}</p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
