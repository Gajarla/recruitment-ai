import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { trackerApi, type Currency } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";

type NewRow = { code: string; name: string; symbol: string; exchangeRate: string };
const EMPTY_NEW: NewRow = { code: "", name: "", symbol: "", exchangeRate: "1" };

export default function Currencies() {
  const queryClient = useQueryClient();
  const { data: currencies, isLoading } = useQuery({ queryKey: ["currencies"], queryFn: trackerApi.currencies });
  const [adding, setAdding] = useState(false);
  const [newRow, setNewRow] = useState<NewRow>(EMPTY_NEW);
  const [editId, setEditId] = useState<number | null>(null);
  const [editRate, setEditRate] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["currencies"] });

  const create = useMutation({
    mutationFn: () =>
      trackerApi.createCurrency({ code: newRow.code, name: newRow.name, symbol: newRow.symbol, exchangeRate: Number(newRow.exchangeRate) || 1 }),
    onSuccess: () => {
      toast.success("Currency added");
      setAdding(false);
      setNewRow(EMPTY_NEW);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateRate = useMutation({
    mutationFn: (id: number) => trackerApi.updateCurrency(id, { exchangeRate: Number(editRate) }),
    onSuccess: () => {
      toast.success("Exchange rate updated");
      setEditId(null);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleStatus = useMutation({
    mutationFn: (c: Currency) => trackerApi.updateCurrency(c.id, { status: c.status === "Active" ? "Inactive" : "Active" }),
    onSuccess: invalidate,
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => trackerApi.deleteCurrency(id),
    onSuccess: () => {
      toast.success("Currency deleted");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Currencies</h1>
        </div>
        <Button onClick={() => setAdding((a) => !a)}>
          <Plus className="size-4" /> Add Currency
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Supported Currencies</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Symbol</TableHead>
                    <TableHead>Base Exchange Rate</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {adding && (
                    <TableRow>
                      <TableCell><Input value={newRow.code} onChange={(e) => setNewRow({ ...newRow, code: e.target.value.toUpperCase() })} placeholder="USD" className="w-20" /></TableCell>
                      <TableCell><Input value={newRow.name} onChange={(e) => setNewRow({ ...newRow, name: e.target.value })} placeholder="US Dollar" /></TableCell>
                      <TableCell><Input value={newRow.symbol} onChange={(e) => setNewRow({ ...newRow, symbol: e.target.value })} placeholder="$" className="w-16" /></TableCell>
                      <TableCell><Input type="number" step="0.0001" value={newRow.exchangeRate} onChange={(e) => setNewRow({ ...newRow, exchangeRate: e.target.value })} className="w-28" /></TableCell>
                      <TableCell colSpan={2}>
                        <Button size="sm" onClick={() => create.mutate()} disabled={create.isPending || !newRow.code || !newRow.name || !newRow.symbol}>
                          <Save className="size-3.5" /> Save
                        </Button>
                      </TableCell>
                    </TableRow>
                  )}
                  {(currencies ?? []).map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.code}</TableCell>
                      <TableCell>{c.name}</TableCell>
                      <TableCell>{c.symbol}</TableCell>
                      <TableCell>
                        {editId === c.id ? (
                          <div className="flex items-center gap-2">
                            <Input type="number" step="0.0001" value={editRate} onChange={(e) => setEditRate(e.target.value)} className="w-28" />
                            <Button size="sm" onClick={() => updateRate.mutate(c.id)} disabled={updateRate.isPending}>Save</Button>
                          </div>
                        ) : (
                          <button className="hover:underline" onClick={() => { setEditId(c.id); setEditRate(String(c.exchange_rate)); }}>
                            {c.exchange_rate}
                          </button>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={c.status === "Active" ? "success" : "secondary"}
                          className="cursor-pointer"
                          onClick={() => toggleStatus.mutate(c)}
                        >
                          {c.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <button
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => window.confirm(`Delete ${c.code}?`) && remove.mutate(c.id)}
                          aria-label="Delete"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="text-xs text-muted-foreground mt-3">
            Click a Base Exchange Rate to edit it, or a Status badge to toggle Active/Inactive.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
