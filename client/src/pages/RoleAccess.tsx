import { Check, Minus, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type Cell = "yes" | "no" | "scoped";

function AccessCell({ value, note }: { value: Cell; note?: string }) {
  if (value === "yes") {
    return (
      <div className="flex items-center gap-1.5 text-success">
        <Check className="size-4" /> {note}
      </div>
    );
  }
  if (value === "scoped") {
    return (
      <div className="flex items-center gap-1.5 text-gold">
        <Minus className="size-4" /> {note}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5 text-muted-foreground/50">
      <X className="size-4" />
    </div>
  );
}

const ROLE_COLUMNS = ["Admin", "HR", "Recruiter — EU/USA/India"] as const;

const RECRUITING_ROWS: Array<{ capability: string; access: [Cell, Cell, Cell]; notes?: [string?, string?, string?] }> = [
  { capability: "View Dashboard", access: ["no", "yes", "scoped"], notes: [, , "own region only"] },
  { capability: "View Positions", access: ["no", "yes", "yes"] },
  { capability: "Create / edit / delete Positions", access: ["no", "yes", "no"] },
  { capability: "View Submissions", access: ["no", "yes", "scoped"], notes: [, "all regions", "own region only"] },
  { capability: "Create / edit / delete Submissions", access: ["no", "yes", "scoped"], notes: [, "all regions", "own region only"] },
  { capability: "View Shortlisted / Rejected / Summary", access: ["no", "yes", "scoped"], notes: [, , "own region only"] },
  { capability: "View Workflow Pipeline", access: ["no", "yes", "yes"] },
  { capability: "Download original / Sailotech-branded resumes", access: ["no", "yes", "yes"], notes: [, "toggle-gated — see Settings", "toggle-gated — see Settings"] },
  { capability: "Generate AI interview questions", access: ["no", "yes", "scoped"], notes: [, , "own region only"] },
  { capability: "View / schedule Interviews", access: ["no", "yes", "scoped"], notes: [, "all regions", "own region only"] },
  { capability: "View JD Library", access: ["no", "yes", "yes"] },
  { capability: "Create / edit / publish JDs in the Library", access: ["no", "yes", "no"], notes: [, "toggle-gated — see Settings"] },
  { capability: "Generate Reports (PDF)", access: ["no", "yes", "scoped"], notes: [, "all regions", "own region only"] },
  { capability: "Preview / purge old closed records (data retention)", access: ["no", "yes", "no"] },
];

const CONFIG_ROWS: Array<{ capability: string; access: [Cell, Cell, Cell]; notes?: [string?, string?, string?] }> = [
  { capability: "View lookup Lists (dropdown values)", access: ["yes", "yes", "yes"] },
  { capability: "Create / edit / delete List values", access: ["yes", "no", "no"] },
  { capability: "View the Users directory", access: ["yes", "scoped", "no"], notes: [, "names only, for the Recruiter/Owner picker"] },
  { capability: "Create / edit / delete Users, reset passwords", access: ["yes", "no", "no"] },
  { capability: "View this Role Access page", access: ["yes", "no", "no"] },
  { capability: "View the Audit Log", access: ["yes", "no", "no"] },
  { capability: "Configure Scoring Models (weights & threshold)", access: ["yes", "no", "no"] },
  { capability: "Manage Currencies & exchange rates", access: ["yes", "no", "no"] },
  { capability: "Configure System Settings (AI model, session, upload limit)", access: ["yes", "no", "no"] },
  { capability: "Toggle HR role permissions", access: ["yes", "no", "no"] },
];

function AccessTable({ rows }: { rows: typeof RECRUITING_ROWS }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Capability</TableHead>
          {ROLE_COLUMNS.map((r) => (
            <TableHead key={r}>{r}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.capability}>
            <TableCell className="font-medium">{row.capability}</TableCell>
            {row.access.map((cell, i) => (
              <TableCell key={i}>
                <AccessCell value={cell} note={row.notes?.[i]} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function RoleAccess() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Role Access</h1>
      </div>

      <div className="flex flex-wrap gap-3">
        <Badge variant="secondary" className="gap-1.5">
          <Check className="size-3.5 text-success" /> Full access
        </Badge>
        <Badge variant="secondary" className="gap-1.5">
          <Minus className="size-3.5 text-gold" /> Scoped access
        </Badge>
        <Badge variant="secondary" className="gap-1.5">
          <X className="size-3.5 text-muted-foreground/50" /> No access
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Recruiting Screens</CardTitle>
        </CardHeader>
        <CardContent>
          <AccessTable rows={RECRUITING_ROWS} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">System Configuration</CardTitle>
        </CardHeader>
        <CardContent>
          <AccessTable rows={CONFIG_ROWS} />
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground max-w-2xl">
        This page documents the access rules exactly as they're enforced by the server on every
        request — not just what the menu shows. It's read-only by design: these boundaries (which
        role manages recruiting vs. which role manages the system) are structural, not something to
        toggle per account.
      </p>
    </div>
  );
}
