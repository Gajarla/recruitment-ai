import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Truncates to a preview length for compact table rows — full text stays available via the row's detail dialog. */
export function truncateText(text: string | null | undefined, maxLen = 130): string {
  if (!text) return "";
  return text.length > maxLen ? `${text.slice(0, maxLen).trimEnd()}…` : text;
}
