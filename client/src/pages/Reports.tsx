import { BarChart3, Download, FileText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { trackerApi } from "@/lib/tracker-api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const REPORT_TYPES = [
  { value: "positions", label: "Position Status & Pipeline Coverage" },
  { value: "submissions", label: "Submissions Summary" },
  { value: "recruiters", label: "Recruiter Performance" },
] as const;

const DATE_RANGES = [
  { value: "7", label: "Last 7 Days" },
  { value: "30", label: "Last 30 Days" },
  { value: "90", label: "Last 90 Days" },
  { value: "all", label: "All Time" },
];

export default function Reports() {
  const [type, setType] = useState<(typeof REPORT_TYPES)[number]["value"]>("positions");
  const [days, setDays] = useState("30");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Report Builder</h1>
        <p className="text-sm text-muted-foreground mt-1">Generate comprehensive analytics and submission decks.</p>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-5">
          <div>
            <p className="font-display text-base font-semibold flex items-center gap-2">
              <BarChart3 className="size-4 text-gold" /> Configure Report
            </p>
            <p className="text-sm text-muted-foreground mt-0.5">Select report parameters to export data.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label className="mb-1.5">Report Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {REPORT_TYPES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Format</Label>
              <Select value="pdf" disabled>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pdf">PDF Document</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Date Range</Label>
              <Select value={days} onValueChange={setDays}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DATE_RANGES.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button asChild>
            <a href={trackerApi.reportUrl(type, days)} download>
              <Download className="size-4" /> Generate &amp; Download
            </a>
          </Button>
        </CardContent>
      </Card>

      <Card className="max-w-sm bg-muted/30">
        <CardContent className="pt-6 space-y-3">
          <FileText className="size-5 text-blue-600" />
          <div>
            <p className="font-display text-base font-semibold">Scheduled Reports</p>
            <p className="text-sm text-muted-foreground mt-0.5">Set up automated weekly delivery to stakeholders.</p>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              toast.info("Scheduled delivery isn't available yet — this portal has no outbound email configured. Use Generate & Download for now.")
            }
          >
            Configure Schedule
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
