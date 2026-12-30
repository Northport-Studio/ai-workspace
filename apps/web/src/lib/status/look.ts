/** How status pages and incidents look in the app (A63): `@yard/shared/status` tones as Pane badge tones. */
import type { BadgeTone } from "@yard/shared/ui";

type ViewTone = "ok" | "warn" | "danger" | "info" | "neutral";

const BADGE: Record<ViewTone, BadgeTone> = { ok: "success", warn: "warning", danger: "danger", info: "info", neutral: "neutral" };

export function badgeTone(tone: string): BadgeTone {
	return BADGE[tone as ViewTone] ?? "neutral";
}

/** The dot colour for a tone. */
export function toneColor(tone: string): string {
	return tone === "ok" ? "var(--success)" : tone === "warn" ? "var(--warning)" : tone === "danger" ? "var(--danger)" : tone === "info" ? "var(--info)" : "var(--text-3)";
}

/** A date and time, short: `Dec 30, 14:05`. */
export function shortTime(iso: string | null | undefined): string {
	const t = Date.parse(iso ?? "");
	if (Number.isNaN(t)) return "";
	return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
