import { useMemo, useState } from "react";

export type SortDir = "asc" | "desc";

/** Generic client-side sort: pass a map of column key -> accessor, get back sorted data + header helpers. */
export function useSort<T, K extends string>(
  data: T[],
  accessors: Record<K, (item: T) => string | number | null | undefined>,
  initial?: { key: K; dir?: SortDir }
) {
  const [sortKey, setSortKey] = useState<K | null>(initial?.key ?? null);
  const [sortDir, setSortDir] = useState<SortDir>(initial?.dir ?? "asc");

  const sorted = useMemo(() => {
    if (!sortKey) return data;
    const accessor = accessors[sortKey];
    const copy = [...data];
    copy.sort((a, b) => {
      const av = accessor(a);
      const bv = accessor(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [data, accessors, sortKey, sortDir]);

  const toggleSort = (key: K) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("asc");
    } else {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    }
  };

  return { sorted, sortKey, sortDir, toggleSort };
}
