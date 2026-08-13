import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Briefcase,
  CalendarCheck,
  Coins,
  Flag,
  Globe,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { trackerApi, type ListItem } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CATEGORY_LABELS: Record<string, string> = {
  region: "Regions",
  candidate_status: "Candidate Status",
  work_authorization: "Work Authorization",
  currency: "Currencies",
  interview_round: "Interview Round",
  priority: "Priority",
  position_status: "Position Status",
};

const CATEGORY_ICONS: Record<string, typeof Globe> = {
  region: Globe,
  candidate_status: Activity,
  work_authorization: ShieldCheck,
  currency: Coins,
  interview_round: CalendarCheck,
  priority: Flag,
  position_status: Briefcase,
};

function CategoryTile({ category, items, onOpen }: { category: string; items: ListItem[]; onOpen: () => void }) {
  const Icon = CATEGORY_ICONS[category] ?? Globe;
  return (
    <Card onClick={onOpen} className="cursor-pointer transition-transform hover:-translate-y-0.5">
      <CardContent className="pt-6 flex flex-col items-center text-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-primary/15">
          <Icon className="size-5 text-foreground/70" />
        </span>
        <div>
          <p className="font-display font-semibold">{CATEGORY_LABELS[category] ?? category}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {items.length} value{items.length === 1 ? "" : "s"}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function CategoryDialog({ category, items, onClose }: { category: string; items: ListItem[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [newValue, setNewValue] = useState("");
  const [newDefinition, setNewDefinition] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editDefinition, setEditDefinition] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["lists"] });

  const create = useMutation({
    mutationFn: () => trackerApi.createListItem({ category, value: newValue, definition: newDefinition || null, sortOrder: items.length }),
    onSuccess: () => {
      setAdding(false);
      setNewValue("");
      setNewDefinition("");
      invalidate();
      toast.success("Added");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const update = useMutation({
    mutationFn: (id: number) => trackerApi.updateListItem(id, { value: editValue, definition: editDefinition || null }),
    onSuccess: () => {
      setEditingId(null);
      invalidate();
      toast.success("Updated");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => trackerApi.deleteListItem(id),
    onSuccess: () => {
      invalidate();
      toast.success("Deleted");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center justify-between gap-3 pr-6">
            <span>{CATEGORY_LABELS[category] ?? category}</span>
            <Button size="sm" variant="outline" onClick={() => setAdding((a) => !a)}>
              <Plus className="size-3.5" /> Add
            </Button>
          </DialogTitle>
        </DialogHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Value</TableHead>
              <TableHead>Definition</TableHead>
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {adding && (
              <TableRow>
                <TableCell><Input value={newValue} onChange={(e) => setNewValue(e.target.value)} placeholder="Value" /></TableCell>
                <TableCell><Input value={newDefinition} onChange={(e) => setNewDefinition(e.target.value)} placeholder="Definition" /></TableCell>
                <TableCell>
                  <Button size="sm" onClick={() => create.mutate()} disabled={!newValue.trim() || create.isPending}>
                    Save
                  </Button>
                </TableCell>
              </TableRow>
            )}
            {items.map((item) =>
              editingId === item.id ? (
                <TableRow key={item.id}>
                  <TableCell><Input value={editValue} onChange={(e) => setEditValue(e.target.value)} /></TableCell>
                  <TableCell><Input value={editDefinition} onChange={(e) => setEditDefinition(e.target.value)} /></TableCell>
                  <TableCell>
                    <Button size="sm" onClick={() => update.mutate(item.id)} disabled={update.isPending}>
                      Save
                    </Button>
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={item.id}>
                  <TableCell className="font-medium whitespace-nowrap">{item.value}</TableCell>
                  <TableCell className="text-muted-foreground whitespace-normal">{item.definition}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <button
                        className="text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditValue(item.value);
                          setEditDefinition(item.definition ?? "");
                        }}
                        aria-label="Edit"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => window.confirm(`Delete "${item.value}"?`) && remove.mutate(item.id)}
                        aria-label="Delete"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </TableCell>
                </TableRow>
              )
            )}
            {items.length === 0 && !adding && (
              <TableRow>
                <TableCell colSpan={3} className="text-sm text-muted-foreground text-center py-6">
                  No values yet — click "Add" to create one.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </DialogContent>
    </Dialog>
  );
}

export default function Lists() {
  const { data: lists, isLoading } = useQuery({ queryKey: ["lists"], queryFn: trackerApi.lists });
  const [openCategory, setOpenCategory] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Lists</h1>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Object.entries(lists ?? {}).map(([category, items]) => (
            <CategoryTile key={category} category={category} items={items} onOpen={() => setOpenCategory(category)} />
          ))}
        </div>
      )}

      {openCategory && lists?.[openCategory] && (
        <CategoryDialog category={openCategory} items={lists[openCategory]} onClose={() => setOpenCategory(null)} />
      )}
    </div>
  );
}
