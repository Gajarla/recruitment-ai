import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PaginationBar({
  page,
  pageCount,
  totalItems,
  startIndex,
  pageSize,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  totalItems: number;
  startIndex: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  if (totalItems === 0) return null;
  const rangeStart = startIndex + 1;
  const rangeEnd = Math.min(startIndex + pageSize, totalItems);

  return (
    <div className="flex items-center justify-between pt-3 text-sm text-muted-foreground">
      <span>
        {rangeStart}–{rangeEnd} of {totalItems}
      </span>
      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" className="size-7" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="px-2 tabular-nums">
            {page} / {pageCount}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pageCount}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
