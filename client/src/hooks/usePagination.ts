import { useEffect, useMemo, useState } from "react";

/** Generic client-side pagination. Resets to page 1 whenever the underlying data length/identity changes meaningfully. */
export function usePagination<T>(data: T[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(data.length / pageSize));

  useEffect(() => {
    if (page > pageCount) setPage(1);
  }, [pageCount, page]);

  const pageItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return data.slice(start, start + pageSize);
  }, [data, page, pageSize]);

  return {
    page,
    setPage,
    pageCount,
    pageItems,
    pageSize,
    totalItems: data.length,
    startIndex: (page - 1) * pageSize,
  };
}
