import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MatchLike } from "@/lib/matchLike";

function dayKey(iso: string) {
  return iso.slice(0, 10);
}

export function MatchesOverTimeChart({ matches }: { matches: MatchLike[] }) {
  if (matches.length === 0) {
    return <p className="text-sm text-muted-foreground py-16 text-center">No matches yet.</p>;
  }

  const counts = new Map<string, number>();
  for (const m of matches) {
    const key = dayKey(m.createdAt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const data = [...counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, count]) => ({ date: date.slice(5), count }));

  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="date" tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} width={28} />
        <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
        <Line type="monotone" dataKey="count" name="Matches" stroke="#e7b022" strokeWidth={2} dot={{ r: 3, fill: "#e7b022" }} activeDot={{ r: 5 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
