const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `just now`, `2m ago`, `3h ago`, `yesterday`, `4 days ago`, then a date. */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
	if (!iso) return "";
	const at = Date.parse(iso);
	if (Number.isNaN(at)) return "";
	const ago = Math.max(0, now - at);
	if (ago < MINUTE) return "just now";
	if (ago < HOUR) return `${Math.floor(ago / MINUTE)}m ago`;
	if (ago < DAY) return `${Math.floor(ago / HOUR)}h ago`;
	if (ago < 2 * DAY) return "yesterday";
	if (ago < 14 * DAY) return `${Math.floor(ago / DAY)} days ago`;
	return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
