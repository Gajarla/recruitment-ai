import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, RefreshCw } from "lucide-react";
import type { PositionStatusEntry } from "@/lib/tracker-api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STAGE_COLORS: Record<string, string> = {
  Screening: "#60a5fa",
  Submitted: "#34d399",
  Interview: "#fb923c",
  "Offer/Hold": "#a78bfa",
  Selected: "#0c8a2e",
  Joined: "#7c3aed",
  Closed: "#9ca3af",
};

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function PositionStatusChart({
  positionStatus,
  stageTotals,
  stageOrder,
  regions,
  onRefresh,
}: {
  positionStatus: PositionStatusEntry[];
  stageTotals: Record<string, number>;
  stageOrder: string[];
  regions: string[];
  onRefresh: () => void;
}) {
  const [activeRegion, setActiveRegion] = useState<string>("All Regions");
  const [activeStages, setActiveStages] = useState<Set<string>>(() => new Set(stageOrder));
  const [selectedPositionId, setSelectedPositionId] = useState<number | null>(null);

  const toggleStage = (stage: string) => {
    setActiveStages((prev) => {
      const next = new Set(prev);
      if (next.has(stage)) {
        // Never allow the last active stage to be turned off — an empty chart reads as broken, not filtered.
        if (next.size > 1) next.delete(stage);
      } else {
        next.add(stage);
      }
      return next;
    });
  };

  // Per-position counts for the currently selected region (or the combined total across all regions).
  const rows = useMemo(() => {
    return positionStatus
      .map((p) => {
        const source = activeRegion === "All Regions" ? p.totals : (p.regions[activeRegion] ?? {});
        const visibleTotal = stageOrder.reduce((sum, stage) => sum + (activeStages.has(stage) ? source[stage] ?? 0 : 0), 0);
        return { ...p, source, visibleTotal };
      })
      .filter((p) => p.visibleTotal > 0)
      .sort((a, b) => b.visibleTotal - a.visibleTotal);
  }, [positionStatus, activeRegion, activeStages, stageOrder]);

  const chartData = rows.map((p) => ({
    position: p.position.length > 22 ? `${p.position.slice(0, 22)}…` : p.position,
    positionId: p.positionId,
    ...p.source,
  }));

  const grandTotal = rows.reduce((sum, p) => sum + p.visibleTotal, 0);
  const selectedPosition = rows.find((p) => p.positionId === selectedPositionId);

  const exportCsv = () => {
    const header = ["Position Code", "Position", "Region", ...stageOrder.filter((s) => activeStages.has(s)), "Total"];
    const body = rows.map((p) => [
      p.positionCode,
      p.position,
      activeRegion,
      ...stageOrder.filter((s) => activeStages.has(s)).map((s) => String(p.source[s] ?? 0)),
      String(p.visibleTotal),
    ]);
    downloadCsv("position-status.csv", [header, ...body]);
  };

  if (positionStatus.length === 0) {
    return <p className="text-sm text-muted-foreground py-10 text-center">No submissions yet — position status will appear here once candidates are added.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-muted-foreground">Click a stage pill to filter, a region pill to scope, or a bar to see its region breakdown.</p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="size-8" onClick={onRefresh} aria-label="Refresh">
            <RefreshCw className="size-3.5" />
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download className="size-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground mr-1">Region:</span>
        {["All Regions", ...regions].map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setActiveRegion(r)}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-medium border transition-colors",
              activeRegion === r ? "bg-gold text-gold-foreground border-gold" : "border-border/70 text-muted-foreground hover:border-gold/40"
            )}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {stageOrder.map((stage) => {
          const active = activeStages.has(stage);
          const count = activeRegion === "All Regions" ? stageTotals[stage] ?? 0 : rows.reduce((s, p) => s + (p.source[stage] ?? 0), 0);
          return (
            <button
              key={stage}
              type="button"
              onClick={() => toggleStage(stage)}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-semibold transition-opacity",
                active ? "opacity-100" : "opacity-35"
              )}
              style={{ backgroundColor: STAGE_COLORS[stage], color: "#1a1408" }}
            >
              {stage} {count}
            </button>
          );
        })}
        <span className="text-xs text-muted-foreground ml-auto">Total: {grandTotal}</span>
      </div>

      {selectedPosition && (
        <div className="rounded-lg border border-gold/30 bg-gold/5 p-3">
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-sm font-semibold">{selectedPosition.position}</p>
            <button type="button" onClick={() => setSelectedPositionId(null)} className="text-xs text-muted-foreground hover:text-foreground">
              Close ✕
            </button>
          </div>
          <p className="text-xs text-muted-foreground mb-2">Region breakdown{activeRegion !== "All Regions" ? ` (scoped to ${activeRegion})` : ""}</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(activeRegion === "All Regions" ? regions : [activeRegion]).map((r) => {
              const regionData = selectedPosition.regions[r] ?? {};
              const total = stageOrder.reduce((sum, s) => sum + (activeStages.has(s) ? regionData[s] ?? 0 : 0), 0);
              return (
                <div key={r} className="rounded-md bg-background px-2.5 py-1.5 text-xs flex items-center justify-between">
                  <span className="text-muted-foreground">{r}</span>
                  <span className="font-semibold tabular-nums">{total}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ResponsiveContainer width="100%" height={Math.max(160, chartData.length * 46)}>
        <BarChart
          data={chartData}
          layout="vertical"
          margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
          onClick={(state) => {
            const index = typeof state?.activeTooltipIndex === "number" ? state.activeTooltipIndex : undefined;
            const id = index != null ? chartData[index]?.positionId : undefined;
            if (id != null) setSelectedPositionId((cur) => (cur === id ? null : id));
          }}
        >
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
          <YAxis
            type="category"
            dataKey="position"
            width={160}
            tick={{ fontSize: 12, fill: "var(--foreground)" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)" }}
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
          />
          {stageOrder
            .filter((s) => activeStages.has(s))
            .map((stage, i, arr) => (
              <Bar
                key={stage}
                dataKey={stage}
                stackId="a"
                fill={STAGE_COLORS[stage]}
                maxBarSize={28}
                radius={i === arr.length - 1 ? [0, 4, 4, 0] : undefined}
                cursor="pointer"
              />
            ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
