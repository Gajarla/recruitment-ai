import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

export function ScoreRangeFilter({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Label className="text-muted-foreground whitespace-nowrap">Min score</Label>
      <Input
        type="number"
        min={0}
        max={100}
        value={value || ""}
        onChange={(e) => onChange(e.target.value ? Math.max(0, Math.min(100, Number(e.target.value))) : 0)}
        placeholder="0"
        className="w-20"
      />
      <span className="text-muted-foreground">%</span>
    </div>
  );
}
