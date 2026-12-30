/**
 * Automation triggers (plan A, A56): when a `.flow` runs next (schedule and ping triggers, on `schedule.ts`), whether an
 * object or run event starts it, a heartbeat's state from its pings, and the webhook and ping tokens. Pure; the API
 * keeps `automation.next_run_at` and the tokens, the runner runs. Structural types: `@yard/shared`'s `FlowTrigger` fits.
 */
import { DEFAULT_TIMEZONE, nextFireAt, scheduleProblem } from "./schedule";

export type TriggerLike =
	| { type: "schedule"; every?: string; cron?: string; timezone?: string }
	| { type: "ping"; schedule: string; timezone?: string; graceSeconds?: number; maxRuntimeSeconds?: number }
	| { type: "event"; on: string[]; filter?: Record<string, string> }
	| { type: "manual" | "webhook" | "tag" | "files" };

/** The schedule string a trigger fires on (`5m` or a cron), or null for one that does not run on a clock. */
export function scheduleOfTrigger(t: TriggerLike): string | null {
	if (t.type === "schedule") return (t.every ?? t.cron)?.trim() || null;
	if (t.type === "ping") return t.schedule.trim() || null;
	return null;
}

/** What is wrong with each clock trigger (`triggers.0: …`); empty when all are fine. */
export function triggerProblems(triggers: readonly TriggerLike[], minSeconds?: number): string[] {
	const out: string[] = [];
	triggers.forEach((t, i) => {
		if (t.type === "schedule" && !t.every && !t.cron) out.push(`triggers.${i}: a schedule needs "every" or "cron"`);
		if (t.type === "schedule" && t.every && t.cron) out.push(`triggers.${i}: use "every" or "cron", not both`);
		const s = scheduleOfTrigger(t);
		if (!s) return;
		const tz = "timezone" in t && t.timezone ? t.timezone : DEFAULT_TIMEZONE;
		const problem = scheduleProblem(s, tz, minSeconds);
		if (problem) out.push(`triggers.${i}: ${problem}`);
	});
	return out;
}

/**
 * When the flow runs next on its `schedule` triggers (the earliest), after `from`. Ping triggers do not start runs (the
 * thing outside does); their deadline is `heartbeatState`'s `dueAt`.
 */
export function nextRunOf(triggers: readonly TriggerLike[], from: Date = new Date()): Date | null {
	let best: Date | null = null;
	for (const t of triggers) {
		if (t.type !== "schedule") continue;
		const s = scheduleOfTrigger(t);
		if (!s) continue;
		const next = nextFireAt(s, { from, timezone: t.timezone ?? DEFAULT_TIMEZONE });
		if (next && (!best || next < best)) best = next;
	}
	return best;
}

/** An object or run event (`item.moved`, `run.finished`) with flat fields a trigger's `filter` reads. */
export interface FlowEvent {
	name: string;
	fields?: Record<string, string | number | boolean | null | undefined>;
}

/** `item.*` matches `item.moved`; `*` matches every event; otherwise the exact name. */
const nameMatches = (pattern: string, name: string): boolean => pattern === "*" || pattern === name || (pattern.endsWith(".*") && name.startsWith(pattern.slice(0, -1)));

/** Whether an event trigger starts a run for `event`: a name it listens for, and every filter field equal (`*` any). */
export function eventMatches(t: TriggerLike, event: FlowEvent): boolean {
	if (t.type !== "event") return false;
	if (!t.on.some((p) => nameMatches(p, event.name))) return false;
	for (const [key, want] of Object.entries(t.filter ?? {})) {
		const have = event.fields?.[key];
		if (want === "*") {
			if (have === undefined || have === null) return false;
		} else if (String(have ?? "") !== want) return false;
	}
	return true;
}

export type HeartbeatState = "new" | "healthy" | "late" | "stuck";

/**
 * A heartbeat's state now: `new` before its first ping; `late` when the expected ping (the schedule's next fire after the
 * last ping) plus `graceSeconds` has passed; `stuck` when a start ping has no finish within `maxRuntimeSeconds`.
 */
export function heartbeatState(
	t: Extract<TriggerLike, { type: "ping" }>,
	seen: { lastPingAt: Date | null; startedAt?: Date | null },
	now: Date = new Date(),
): { state: HeartbeatState; dueAt: Date | null } {
	if (seen.startedAt && t.maxRuntimeSeconds && (!seen.lastPingAt || seen.startedAt > seen.lastPingAt) && now.getTime() - seen.startedAt.getTime() > t.maxRuntimeSeconds * 1000) {
		return { state: "stuck", dueAt: null };
	}
	if (!seen.lastPingAt) return { state: "new", dueAt: null };
	const expected = nextFireAt(t.schedule, { from: seen.lastPingAt, timezone: t.timezone ?? DEFAULT_TIMEZONE });
	if (!expected) return { state: "healthy", dueAt: null };
	const dueAt = new Date(expected.getTime() + (t.graceSeconds ?? 300) * 1000);
	return { state: now > dueAt ? "late" : "healthy", dueAt };
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** A new webhook (`whk_…`) or ping (`png_…`) token: 32 random base62 characters. Kept only in the index, never in a file. */
export function newTriggerToken(prefix: "whk" | "png"): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	let out = "";
	// 62 does not divide 256: drop the bytes that would bias the first letters.
	for (const b of bytes) if (b < 248) out += ALPHABET[b % 62];
	while (out.length < 32) {
		const [b] = crypto.getRandomValues(new Uint8Array(1));
		if (b! < 248) out += ALPHABET[b! % 62];
	}
	return `${prefix}_${out}`;
}
