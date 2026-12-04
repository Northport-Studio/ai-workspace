/**
 * Which messages of a conversation go in as context: the `range` a conversation ref carries (`EntityRef.range`).
 * The same selection runs in the browser (the picker's and the chip's size) and in the API (the file the agent
 * reads), so what the chip says is what the agent gets. A chosen message always brings its thread.
 */

/** The last `count` messages (the default, 50), today's, from one message on, picked ones, one thread, or between two times. */
export type ConversationRange =
	| { kind: "recent"; count: number }
	/** `since`: the start of the chooser's day (ISO); left out, the start of the day in UTC when it is read. */
	| { kind: "today"; since?: string }
	| { kind: "from"; seq: number }
	| { kind: "selected"; seqs: number[] }
	/** The thread of the message `seq` (its root, or any reply in it). */
	| { kind: "thread"; seq: number }
	/** From `from` up to, not including, `to` (ISO times: the chooser's days turned into times). */
	| { kind: "dates"; from: string; to: string };

export type ConversationRangeKind = ConversationRange["kind"];

export const RANGE_KINDS: readonly ConversationRangeKind[] = ["recent", "today", "from", "selected", "thread", "dates"];
export const RECENT_DEFAULT = 50;
/** The most messages a range writes: past it the oldest are left out (and the file says so). */
export const RANGE_MAX = 1000;

export const DEFAULT_RANGE: ConversationRange = { kind: "recent", count: RECENT_DEFAULT };

/** The words of each choice, in the picker's order. */
export const RANGE_CHOICES: { kind: ConversationRangeKind; label: string }[] = [
	{ kind: "recent", label: "Recent" },
	{ kind: "today", label: "Today" },
	{ kind: "from", label: "From" },
	{ kind: "selected", label: "Selected" },
	{ kind: "thread", label: "Thread" },
	{ kind: "dates", label: "Dates" },
];

/** What a selection reads of a message: the API's rows and the browser's DTOs both have it. */
export interface RangeMessage {
	id: string;
	seq: number;
	threadRootId: string | null;
	/** ISO time. */
	createdAt: string;
	deletedAt?: string | null;
}

/** One message of a selection: a channel message (depth 0) or a reply under it (depth 1). */
export interface Selected<M extends RangeMessage> {
	message: M;
	depth: 0 | 1;
}

/** A stable key of a range: two equal choices give the same key (`refKey`). */
export function rangeKey(range: ConversationRange): string {
	switch (range.kind) {
		case "recent":
			return `recent:${range.count}`;
		case "today":
			return `today:${range.since ?? ""}`;
		case "from":
			return `from:${range.seq}`;
		case "selected":
			return `selected:${[...new Set(range.seqs)].sort((a, b) => a - b).join(",")}`;
		case "thread":
			return `thread:${range.seq}`;
		case "dates":
			return `dates:${range.from}..${range.to}`;
	}
}

/** The start of `now`'s day in UTC, as ISO: what "today" means when the chooser's day was not sent. */
const utcDayStart = (now: Date): string => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();

const at = (iso: string): number => Date.parse(iso);

/**
 * The channel messages a range picks, by seq: each brings its thread. `messages` may hold replies (the API) or only
 * channel messages (the browser's page of them); deleted ones are never picked.
 */
export function rangeRoots<M extends RangeMessage>(messages: readonly M[], range: ConversationRange, now: Date = new Date()): M[] {
	const live = messages.filter((m) => !m.deletedAt);
	const roots = live.filter((m) => !m.threadRootId).sort((a, b) => a.seq - b.seq);
	const byId = new Map(messages.map((m) => [m.id, m]));
	/** The channel message a message belongs to: itself, or its thread's root. */
	const rootSeq = (seq: number): number | undefined => {
		const m = messages.find((one) => one.seq === seq);
		if (!m) return undefined;
		return m.threadRootId ? byId.get(m.threadRootId)?.seq : m.seq;
	};
	let picked: M[];
	switch (range.kind) {
		case "recent":
			picked = roots.slice(-Math.max(0, Math.min(range.count, RANGE_MAX)));
			break;
		case "today": {
			const since = at(range.since ?? utcDayStart(now));
			picked = roots.filter((m) => at(m.createdAt) >= since);
			break;
		}
		case "from":
			picked = roots.filter((m) => m.seq >= (rootSeq(range.seq) ?? range.seq));
			break;
		case "selected": {
			const want = new Set(range.seqs.map((seq) => rootSeq(seq) ?? seq));
			picked = roots.filter((m) => want.has(m.seq));
			break;
		}
		case "thread": {
			const root = rootSeq(range.seq) ?? range.seq;
			picked = roots.filter((m) => m.seq === root);
			break;
		}
		case "dates": {
			const from = at(range.from);
			const to = at(range.to);
			picked = roots.filter((m) => at(m.createdAt) >= from && at(m.createdAt) < to);
			break;
		}
	}
	return picked.length > RANGE_MAX ? picked.slice(-RANGE_MAX) : picked;
}

/**
 * Exactly the messages of a range, in reading order: each channel message it picks, then its replies (indented).
 * What the agent's file holds.
 */
export function selectRange<M extends RangeMessage>(messages: readonly M[], range: ConversationRange, now: Date = new Date()): Selected<M>[] {
	const replies = new Map<string, M[]>();
	for (const m of messages) {
		if (!m.threadRootId || m.deletedAt) continue;
		replies.set(m.threadRootId, [...(replies.get(m.threadRootId) ?? []), m]);
	}
	return rangeRoots(messages, range, now).flatMap((root) => [{ message: root, depth: 0 as const }, ...(replies.get(root.id) ?? []).sort((a, b) => a.seq - b.seq).map((message) => ({ message, depth: 1 as const }))]);
}

/** How many messages a range holds, from channel messages that know their reply counts (the browser's page). */
export function rangeSize<M extends RangeMessage & { replies?: number }>(messages: readonly M[], range: ConversationRange, now: Date = new Date()): { messages: number; threads: number } {
	const roots = rangeRoots(messages, range, now);
	return { messages: roots.reduce((sum, m) => sum + 1 + (m.replies ?? 0), 0), threads: roots.filter((m) => (m.replies ?? 0) > 0).length };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const day = (iso: string): string => new Date(at(iso)).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * What a range is called after the conversation's name on its chip: "last 50", "today · 23 messages", "4 selected".
 * `size` is how many messages it holds, when known; `start` the time of the message a "from" range starts at.
 */
export function rangeWords(range: ConversationRange, size?: number, start?: string): string {
	const count = size === undefined ? "" : ` · ${plural(size, "message")}`;
	switch (range.kind) {
		case "recent":
			return `last ${range.count}`;
		case "today":
			return `today${count}`;
		case "from":
			return `${start ? `from ${new Date(at(start)).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : `from message ${range.seq}`}${count}`;
		case "selected":
			return `${range.seqs.length} selected`;
		case "thread":
			return `one thread${count}`;
		case "dates": {
			// `to` is the start of the day after the last one chosen.
			const last = new Date(at(range.to) - 1).toISOString();
			const from = day(range.from);
			const to = day(last);
			return `${from === to ? from : `${from} – ${to}`}${count}`;
		}
	}
}

/** A range read from anything (a stored ref, a drag payload): null for what is not one. */
export function parseRange(value: unknown): ConversationRange | null {
	if (!value || typeof value !== "object") return null;
	const r = value as Record<string, unknown>;
	const int = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
	const time = (v: unknown) => typeof v === "string" && !Number.isNaN(Date.parse(v));
	switch (r.kind) {
		case "recent":
			return int(r.count) && (r.count as number) >= 1 ? { kind: "recent", count: Math.min(r.count as number, RANGE_MAX) } : null;
		case "today":
			return r.since === undefined ? { kind: "today" } : time(r.since) ? { kind: "today", since: r.since as string } : null;
		case "from":
			return int(r.seq) ? { kind: "from", seq: r.seq as number } : null;
		case "selected":
			return Array.isArray(r.seqs) && r.seqs.length > 0 && r.seqs.every(int) ? { kind: "selected", seqs: [...new Set(r.seqs as number[])].slice(0, RANGE_MAX) } : null;
		case "thread":
			return int(r.seq) ? { kind: "thread", seq: r.seq as number } : null;
		case "dates":
			return time(r.from) && time(r.to) ? { kind: "dates", from: r.from as string, to: r.to as string } : null;
		default:
			return null;
	}
}

/** The start of `now`'s day where the chooser is, as ISO. */
export const localDayStart = (now: Date): string => new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

/** A day picked in a date field (`YYYY-MM-DD`) as the start of that day where the chooser is; `next` the day after it. */
export function dayTime(day: string, next = false): string {
	const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
	return new Date(y, m - 1, d + (next ? 1 : 0)).toISOString();
}

/** A time as the date field shows its day (`YYYY-MM-DD`), where the chooser is. */
export function dayOf(iso: string): string {
	const t = new Date(at(iso));
	return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

/**
 * What switching the picker to a choice starts at, from the channel messages it lists (oldest first): the last 50,
 * today (the chooser's), the tenth message from the end on, the latest message, the latest thread, today's dates.
 * A choice already made keeps what it was.
 */
export function rangeOfChoice<M extends RangeMessage & { replies?: number }>(kind: ConversationRangeKind, messages: readonly M[], current: ConversationRange, now: Date = new Date()): ConversationRange {
	if (current.kind === kind) return current;
	const roots = messages.filter((m) => !m.threadRootId && !m.deletedAt);
	const last = roots.at(-1);
	switch (kind) {
		case "recent":
			return DEFAULT_RANGE;
		case "today":
			return { kind: "today", since: localDayStart(now) };
		case "from":
			return { kind: "from", seq: roots.at(-Math.min(10, roots.length))?.seq ?? 0 };
		case "selected":
			return { kind: "selected", seqs: last ? [last.seq] : [] };
		case "thread":
			return { kind: "thread", seq: (roots.findLast((m) => (m.replies ?? 0) > 0) ?? last)?.seq ?? 0 };
		case "dates": {
			const today = dayOf(now.toISOString());
			return { kind: "dates", from: dayTime(today), to: dayTime(today, true) };
		}
	}
}

/** A range that can be added: one that picks something. */
export const rangeReady = (range: ConversationRange): boolean => (range.kind === "selected" ? range.seqs.length > 0 : range.kind === "dates" ? Date.parse(range.to) > Date.parse(range.from) : true);
