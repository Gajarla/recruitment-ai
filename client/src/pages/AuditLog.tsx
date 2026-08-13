import { useQuery } from "@tanstack/react-query";
import { FileClock } from "lucide-react";
import { useMemo, useState } from "react";
import { trackerApi, type AuditLogEntry } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchInput } from "@/components/SearchInput";
import { SortableHead } from "@/components/SortableHead";
import { PaginationBar } from "@/components/PaginationBar";
import { ExportCsvButton } from "@/components/ExportCsvButton";
import { useSort } from "@/hooks/useSort";
import { usePagination } from "@/hooks/usePagination";

type SortKey = "time" | "user" | "action";

const ACTION_TONE: Record<string, "destructive" | "gold" | "success" | "secondary" | "outline"> = {
  login: "success",
  login_failed: "destructive",
  logout: "outline",
  user_role_changed: "gold",
  user_password_reset: "gold",
  user_deleted: "destructive",
  position_deleted: "destructive",
  submission_deleted: "destructive",
  list_item_deleted: "destructive",
};

function actionLabel(action: string): string {
  return action.replace(/_/g, " ");
}

export default function AuditLog() {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["audit-log"], queryFn: trackerApi.auditLog, refetchInterval: 10000 });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data ?? [];
    return (data ?? []).filter(
      (e) =>
        (e.user_email || "").toLowerCase().includes(q) ||
        actionLabel(e.action).toLowerCase().includes(q) ||
        (e.details || "").toLowerCase().includes(q) ||
        (e.entity_type || "").toLowerCase().includes(q)
    );
  }, [data, search]);

  const { sorted, sortKey, sortDir, toggleSort } = useSort<AuditLogEntry, SortKey>(filtered, {
    time: (e) => e.created_at,
    user: (e) => e.user_email || "",
    action: (e) => e.action,
  });
  const { page, setPage, pageCount, pageItems, totalItems, startIndex, pageSize } = usePagination(sorted, 20);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="shrink-0">
          <h1 className="font-display text-3xl font-bold tracking-tight flex items-center gap-2">
            <FileClock className="size-6 text-gold" /> Audit Log
          </h1>
          <p className="text-sm text-muted-foreground mt-1">System-wide record of changes and events.</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by user, action, or details…" className="w-72 shrink-0" />
          <ExportCsvButton
            filename="audit-log"
            headers={["S.No", "Time", "User", "Role", "Action", "Entity", "Details", "IP Address"]}
            rows={sorted.map((e, i) => ({
              "S.No": i + 1,
              Time: e.created_at,
              User: e.user_email || "(unauthenticated)",
              Role: e.user_role || "",
              Action: actionLabel(e.action),
              Entity: e.entity_type ? `${e.entity_type} #${e.entity_id ?? ""}` : "",
              Details: e.details || "",
              "IP Address": e.ip_address || "",
            }))}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Event History</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : totalItems === 0 ? (
            <p className="text-sm text-muted-foreground">
              {data && data.length > 0 ? `No entries match "${search}".` : "No activity recorded yet."}
            </p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">S.No</TableHead>
                    <SortableHead label="Timestamp" sortKey="time" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <SortableHead label="Action" sortKey="action" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <SortableHead label="User" sortKey="user" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
                    <TableHead>Entity Type</TableHead>
                    <TableHead>Entity ID</TableHead>
                    <TableHead>Details</TableHead>
                    <TableHead>IP Address</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((e, i) => (
                    <TableRow key={e.id}>
                      <TableCell className="text-muted-foreground tabular-nums">{startIndex + i + 1}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{new Date(e.created_at + "Z").toLocaleString()}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className={`text-xs font-bold uppercase tracking-wide ${ACTION_TONE[e.action] === "destructive" ? "text-destructive" : "text-gold"}`}>
                          {actionLabel(e.action)}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="text-sm font-medium">{e.user_email || "—"}</div>
                        {e.user_role && <div className="text-xs text-muted-foreground">{e.user_role}</div>}
                      </TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{e.entity_type || "—"}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{e.entity_id ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground max-w-sm truncate">{e.details || "—"}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{e.ip_address || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationBar page={page} pageCount={pageCount} totalItems={totalItems} startIndex={startIndex} pageSize={pageSize} onPageChange={setPage} />
            </>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground max-w-2xl">
        Shows the most recent 200 events: logins (including failed attempts), and every create, edit,
        or delete on Positions, Submissions, Users, and Lists.
      </p>
    </div>
  );
}
