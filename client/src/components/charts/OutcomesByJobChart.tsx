import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MatchLike } from "@/lib/matchLike";

export function OutcomesByJobChart({ matches }: { matches: MatchLike[] }) {
  if (matches.length === 0) {
    return <p className="text-sm text-muted-foreground py-16 text-center">No positions or job descriptions scored yet.</p>;
  }

  const byTitle = new Map<string, { Shortlisted: number; Other: number }>();
  for (const m of matches) {
    const row = byTitle.get(m.jobTitle) ?? { Shortlisted: 0, Other: 0 };
    if (m.aboveThreshold) row.Shortlisted += 1;
    else row.Other += 1;
    byTitle.set(m.jobTitle, row);
  }

  const data = [...byTitle.entries()].map(([title, counts]) => ({
    title: title.length > 16 ? `${title.slice(0, 16)}…` : title,
    ...counts,
  }));

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="title"
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
          axisLine={false}
          tickLine={false}
          interval={0}
          angle={-20}
          textAnchor="end"
          height={48}
        />
        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} width={28} />
        <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="Shortlisted" stackId="a" fill="#0c8a2e" maxBarSize={40} />
        <Bar dataKey="Other" stackId="a" fill="#c7ccd3" radius={[4, 4, 0, 0]} maxBarSize={40} />
      </BarChart>
    </ResponsiveContainer>
  );
}
