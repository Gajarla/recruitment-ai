import { cn } from "@/lib/utils";

/**
 * Live "Matching…" indicator for a JD/candidate that has scoring in flight.
 * Shown instead of leaving the pair blank while the OpenAI call is running,
 * so an in-progress pair never reads as a missing or wrong result.
 */
export function ProcessingBadge({ count, label = "Matching", className }: { count: number; label?: string; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-xs font-medium text-gold-foreground",
        className
      )}
    >
      <span className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-gold opacity-75" />
        <span className="relative inline-flex size-1.5 rounded-full bg-gold" />
      </span>
      {label}
      {count > 1 ? ` · ${count}` : "…"}
    </span>
  );
}
