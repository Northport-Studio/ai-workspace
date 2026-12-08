import { timeAgo } from "@yard/shared";

/** `just now`, `2m ago`, `3h ago`, `yesterday`, `4 days ago`, then a date. */
export const relativeTime = (iso: string | null | undefined, now = Date.now()): string => timeAgo(iso, { now, units: "days", dateFrom: 14 });
