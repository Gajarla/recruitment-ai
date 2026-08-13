import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { trackerApi, type Position } from "@/lib/tracker-api";
import { useAuth } from "@/contexts/AuthContext";
import { isHrOrAdmin } from "@/lib/auth-api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchInput } from "@/components/SearchInput";

type FormState = {
  positionCode: string;
  position: string;
  roleType: string;
  businessArea: string;
  preferredRegion1: string;
  preferredRegion2: string;
  openings: number;
  targetSubmissions: number;
  priority: string;
  positionStatus: string;
  hiringManager: string;
  notes: string;
  jdText: string;
  jdFileName: string;
  customer: string;
  interviewPrompt: string;
};

const EMPTY_FORM: FormState = {
  positionCode: "",
  position: "",
  roleType: "",
  businessArea: "",
  preferredRegion1: "",
  preferredRegion2: "",
  openings: 1,
  targetSubmissions: 5,
  priority: "High",
  positionStatus: "Open",
  hiringManager: "",
  notes: "",
  jdText: "",
  jdFileName: "",
  customer: "",
  interviewPrompt: "",
};

/** A short uppercase code suggestion from a title, e.g. "Senior DevOps Engineer" -> "SDE". Still editable.
 *  Exported for QuickCreatePositionDialog, which offers the same suggestion in its own quick-create form. */
export function suggestCode(title: string): string {
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 6);
  return initials || "POS";
}

const PRIORITY_PILL: Record<string, string> = {
  High: "bg-red-100 text-red-700",
  Medium: "bg-amber-100 text-amber-700",
  Low: "bg-slate-100 text-slate-600",
};

export default function Positions() {
  const { user } = useAuth();
  const isHr = isHrOrAdmin(user?.role);
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const [openId, setOpenId] = useState<number | null | "new">(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");

  const { data: positions, isLoading } = useQuery({ queryKey: ["positions"], queryFn: trackerApi.positions, refetchInterval: 10000 });
  const { data: lists } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (positions ?? []).filter((p) => {
      if (statusFilter !== "all" && p.position_status !== statusFilter) return false;
      if (priorityFilter !== "all" && p.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        p.position_code.toLowerCase().includes(q) ||
        p.position.toLowerCase().includes(q) ||
        (p.business_area || "").toLowerCase().includes(q)
      );
    });
  }, [positions, search, statusFilter, priorityFilter]);

  const removeInline = useMutation({
    mutationFn: (id: number) => trackerApi.deletePosition(id),
    onSuccess: () => {
      toast.success("Position deleted");
      queryClient.invalidateQueries({ queryKey: ["positions"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Positions</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage open requisitions and view pipeline coverage.</p>
        </div>
        {isHr && (
          <Button onClick={() => setOpenId("new")}>
            <Plus className="size-4" /> New Position
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="font-display text-lg font-semibold shrink-0">All Positions</h2>
            <div className="flex items-center gap-3 shrink-0">
              <SearchInput value={search} onChange={setSearch} placeholder="Search positions…" className="w-64 shrink-0" />
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(lists?.position_status ?? []).map((s) => <SelectItem key={s.id} value={s.value}>{s.value}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Priorities</SelectItem>
                  {(lists?.priority ?? []).map((p) => <SelectItem key={p.id} value={p.value}>{p.value}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : !positions || positions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No positions yet. {isHr && 'Click "New Position" to create one.'}
            </p>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">No positions match your filters.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Title &amp; Business Area</TableHead>
                  <TableHead>Region</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Openings</TableHead>
                  <TableHead>Target Subs</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-16" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((p) => (
                  <TableRow key={p.id} onClick={() => navigate(`/positions/${p.id}`)} className="cursor-pointer">
                    <TableCell className="font-medium whitespace-nowrap">{p.position_code}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <p className="font-semibold text-gold">{p.position}</p>
                      <p className="text-xs text-muted-foreground">{p.business_area || "—"}</p>
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">{p.preferred_region_1 || "—"}</TableCell>
                    <TableCell>
                      {p.priority ? (
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${PRIORITY_PILL[p.priority] ?? "bg-secondary text-secondary-foreground"}`}>
                          {p.priority}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>{p.openings}</TableCell>
                    <TableCell>{p.target_submissions}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center rounded-full bg-foreground px-2.5 py-0.5 text-xs font-semibold text-background lowercase">
                        {p.position_status}
                      </span>
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {isHr && (
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            className="text-muted-foreground hover:text-foreground"
                            onClick={() => setOpenId(p.id)}
                            aria-label="Edit position"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => window.confirm(`Delete ${p.position}? Linked submissions will be kept but unlinked.`) && removeInline.mutate(p.id)}
                            aria-label="Delete position"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <PositionDialog
        openId={openId}
        onClose={() => setOpenId(null)}
        isHr={isHr}
        positions={positions ?? []}
        lists={lists}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ["positions"] })}
      />
    </div>
  );
}

/** Exported so the Position detail page can reuse the same create/edit form for its "Edit" action
 *  instead of duplicating it. */
export function PositionDialog({
  openId,
  onClose,
  isHr,
  positions,
  lists,
  onSaved,
}: {
  openId: number | null | "new";
  onClose: () => void;
  isHr: boolean;
  positions: Position[];
  lists: ReturnType<typeof trackerApi.lists> extends Promise<infer T> ? T | undefined : never;
  onSaved: () => void;
}) {
  const isNew = openId === "new";
  const existing = typeof openId === "number" ? positions.find((p) => p.id === openId) : undefined;
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  // Pre-fills a brand new Position's Interview Instructions box with the generalized starting
  // prompt — the recruiter tailors it to this specific role before saving, and from that point on
  // this position stores its own independent copy (see DEFAULT_POSITION_INTERVIEW_PROMPT).
  const { data: defaultPrompt } = useQuery({
    queryKey: ["positions", "interview-prompt-default"],
    queryFn: trackerApi.positionInterviewPromptDefault,
  });

  useEffect(() => {
    if (existing) {
      setForm({
        positionCode: existing.position_code,
        position: existing.position,
        roleType: existing.role_type || "",
        businessArea: existing.business_area || "",
        preferredRegion1: existing.preferred_region_1 || "",
        preferredRegion2: existing.preferred_region_2 || "",
        openings: existing.openings,
        targetSubmissions: existing.target_submissions,
        priority: existing.priority || "",
        positionStatus: existing.position_status,
        hiringManager: existing.hiring_manager || "",
        notes: existing.notes || "",
        jdText: existing.jd_text || "",
        jdFileName: existing.jd_file_name || "",
        customer: existing.customer || "",
        interviewPrompt: existing.interview_prompt || "",
      });
    } else if (isNew) {
      setForm({ ...EMPTY_FORM, interviewPrompt: defaultPrompt?.prompt ?? "" });
    }
  }, [existing, isNew, defaultPrompt?.prompt]);

  const save = useMutation({
    mutationFn: () => (isNew ? trackerApi.createPosition(form) : trackerApi.updatePosition(existing!.id, form)),
    onSuccess: () => {
      toast.success(isNew ? "Position created" : "Position updated");
      onSaved();
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: () => trackerApi.deletePosition(existing!.id),
    onSuccess: () => {
      toast.success("Position deleted");
      onSaved();
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const open = openId !== null;
  const regions = lists?.region ?? [];
  const sameRegionError = !!form.preferredRegion1 && !!form.preferredRegion2 && form.preferredRegion1 === form.preferredRegion2;
  const priorities = lists?.priority ?? [];
  const statuses = lists?.position_status ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">{isNew ? "Create Position" : existing?.position}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5">Position Code</Label>
              <Input value={form.positionCode} disabled={!isHr} onChange={(e) => setForm({ ...form, positionCode: e.target.value })} placeholder="e.g. POS-006" />
            </div>
            <div>
              <Label className="mb-1.5">Title</Label>
              <Input value={form.position} disabled={!isHr} onChange={(e) => setForm({ ...form, position: e.target.value })} placeholder="e.g. Senior Program Manager" />
            </div>
            <div>
              <Label className="mb-1.5">Role Type</Label>
              <Input value={form.roleType} disabled={!isHr} onChange={(e) => setForm({ ...form, roleType: e.target.value })} placeholder="e.g. Program Manager" />
            </div>
            <div>
              <Label className="mb-1.5">Business Area</Label>
              <Input value={form.businessArea} disabled={!isHr} onChange={(e) => setForm({ ...form, businessArea: e.target.value })} placeholder="e.g. Financial Services" />
            </div>
            <div>
              <Label className="mb-1.5">Primary Region</Label>
              <Select disabled={!isHr} value={form.preferredRegion1 || undefined} onValueChange={(v) => setForm({ ...form, preferredRegion1: v })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>{regions.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Secondary Region</Label>
              <Select disabled={!isHr} value={form.preferredRegion2 || undefined} onValueChange={(v) => setForm({ ...form, preferredRegion2: v })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>{regions.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
              </Select>
              {sameRegionError && <p className="text-xs text-destructive mt-1">Choose two different regions.</p>}
            </div>
            <div>
              <Label className="mb-1.5">Openings</Label>
              <Input type="number" min={0} value={form.openings} disabled={!isHr} onChange={(e) => setForm({ ...form, openings: Number(e.target.value) })} />
            </div>
            <div>
              <Label className="mb-1.5">Target Submissions</Label>
              <Input type="number" min={0} value={form.targetSubmissions} disabled={!isHr} onChange={(e) => setForm({ ...form, targetSubmissions: Number(e.target.value) })} />
            </div>
            <div>
              <Label className="mb-1.5">Priority</Label>
              <Select disabled={!isHr} value={form.priority || undefined} onValueChange={(v) => setForm({ ...form, priority: v })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{priorities.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Status</Label>
              <Select disabled={!isHr} value={form.positionStatus || undefined} onValueChange={(v) => setForm({ ...form, positionStatus: v })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{statuses.map((r) => <SelectItem key={r.id} value={r.value}>{r.value}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Hiring Manager</Label>
              <Input value={form.hiringManager} disabled={!isHr} onChange={(e) => setForm({ ...form, hiringManager: e.target.value })} placeholder="e.g. John Smith" />
            </div>
            <div>
              <Label className="mb-1.5">Customer / Client</Label>
              <Input value={form.customer} disabled={!isHr} onChange={(e) => setForm({ ...form, customer: e.target.value })} placeholder="e.g. Acme Corp" />
            </div>
          </div>
          <div>
            <Label className="mb-1.5">Notes</Label>
            <Textarea value={form.notes} disabled={!isHr} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Any additional context…" />
          </div>
          <div>
            <Label className="mb-1.5">Interview Instructions</Label>
            <Textarea
              value={form.interviewPrompt}
              disabled={!isHr}
              onChange={(e) => setForm({ ...form, interviewPrompt: e.target.value })}
              placeholder="How should AI-generated interview questions for this role be tailored?"
              rows={5}
            />
            <p className="text-xs text-muted-foreground mt-1">
              Pre-filled with a general starting prompt — edit it for this specific role. Used, together with the
              linked JD and this position's other details, whenever interview questions are generated for a
              candidate submitted against this position.
            </p>
          </div>

          {isHr && (
            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={onClose}>Cancel</Button>
                <Button onClick={() => save.mutate()} disabled={save.isPending || !form.positionCode || !form.position || sameRegionError}>
                  {isNew ? "Create Position" : "Save changes"}
                </Button>
              </div>
              {!isNew && (
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() => window.confirm("Delete this position? Linked submissions will be kept but unlinked.") && remove.mutate()}
                  disabled={remove.isPending}
                >
                  <Trash2 className="size-3.5" /> Delete
                </Button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
