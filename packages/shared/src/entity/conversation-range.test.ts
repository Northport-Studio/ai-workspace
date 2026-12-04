import { describe, expect, test } from "bun:test";
import { DEFAULT_RANGE, parseRange, rangeKey, rangeOfChoice, rangeReady, rangeSize, rangeWords, selectRange, type RangeMessage } from "./conversation-range.ts";

/** A channel: 1..6, two days; 2 has replies 7 and 8 (8 deleted); 4 is deleted; 9 replies to 5. */
const msg = (seq: number, createdAt: string, extra: Partial<RangeMessage> = {}): RangeMessage => ({ id: `m${seq}`, seq, threadRootId: null, createdAt, ...extra });
const messages: RangeMessage[] = [
	msg(1, "2026-12-03T09:00:00Z"),
	msg(2, "2026-12-03T10:00:00Z"),
	msg(3, "2026-12-04T08:00:00Z"),
	msg(4, "2026-12-04T09:00:00Z", { deletedAt: "2026-12-04T09:10:00Z" }),
	msg(5, "2026-12-04T10:00:00Z"),
	msg(6, "2026-12-04T11:00:00Z"),
	msg(7, "2026-12-03T10:05:00Z", { threadRootId: "m2" }),
	msg(8, "2026-12-03T10:06:00Z", { threadRootId: "m2", deletedAt: "2026-12-03T10:07:00Z" }),
	msg(9, "2026-12-04T12:00:00Z", { threadRootId: "m5" }),
];
const seqs = (range: Parameters<typeof selectRange>[1]) => selectRange(messages, range, new Date("2026-12-04T15:00:00Z")).map((s) => `${s.depth ? "  " : ""}${s.message.seq}`);

describe("selectRange", () => {
	test("recent: the last N channel messages, each with its live replies, deleted ones never", () => {
		expect(seqs({ kind: "recent", count: 2 })).toEqual(["5", "  9", "6"]);
		expect(seqs({ kind: "recent", count: 50 })).toEqual(["1", "2", "  7", "3", "5", "  9", "6"]);
	});
	test("today: from the chooser's day start, else the UTC day", () => {
		expect(seqs({ kind: "today" })).toEqual(["3", "5", "  9", "6"]);
		expect(seqs({ kind: "today", since: "2026-12-04T09:30:00Z" })).toEqual(["5", "  9", "6"]);
	});
	test("from a message on; a reply starts at its thread", () => {
		expect(seqs({ kind: "from", seq: 5 })).toEqual(["5", "  9", "6"]);
		expect(seqs({ kind: "from", seq: 7 })).toEqual(["2", "  7", "3", "5", "  9", "6"]);
	});
	test("selected: exactly those, each bringing its thread", () => {
		expect(seqs({ kind: "selected", seqs: [1, 9] })).toEqual(["1", "5", "  9"]);
	});
	test("thread: the root and its replies, from the root or a reply", () => {
		expect(seqs({ kind: "thread", seq: 2 })).toEqual(["2", "  7"]);
		expect(seqs({ kind: "thread", seq: 7 })).toEqual(["2", "  7"]);
	});
	test("dates: from inclusive, to exclusive", () => {
		expect(seqs({ kind: "dates", from: "2026-12-03T00:00:00Z", to: "2026-12-04T00:00:00Z" })).toEqual(["1", "2", "  7"]);
	});
});

describe("size, words and keys", () => {
	test("size counts replies from the page's reply counts", () => {
		const page = messages.filter((m) => !m.threadRootId).map((m) => ({ ...m, replies: m.seq === 2 ? 1 : m.seq === 5 ? 1 : 0 }));
		expect(rangeSize(page, { kind: "today", since: "2026-12-04T00:00:00Z" })).toEqual({ messages: 4, threads: 1 });
	});
	test("chip words", () => {
		expect(rangeWords({ kind: "recent", count: 50 })).toBe("last 50");
		expect(rangeWords({ kind: "today" }, 23)).toBe("today · 23 messages");
		expect(rangeWords({ kind: "selected", seqs: [1, 2, 3, 4] })).toBe("4 selected");
		expect(rangeWords({ kind: "thread", seq: 2 }, 1)).toBe("one thread · 1 message");
	});
	test("the same choice gives the same key", () => {
		expect(rangeKey({ kind: "selected", seqs: [3, 1, 3] })).toBe(rangeKey({ kind: "selected", seqs: [1, 3] }));
	});
	test("each choice starts somewhere that picks something", () => {
		const page = messages.filter((m) => !m.threadRootId).map((m) => ({ ...m, replies: m.seq === 2 ? 1 : 0 }));
		const now = new Date("2026-12-04T12:00:00Z");
		expect(rangeOfChoice("recent", page, { kind: "today" }, now)).toEqual({ kind: "recent", count: 50 });
		expect(rangeOfChoice("thread", page, DEFAULT_RANGE, now)).toEqual({ kind: "thread", seq: 2 });
		expect(rangeOfChoice("selected", page, DEFAULT_RANGE, now)).toEqual({ kind: "selected", seqs: [6] });
		expect(rangeOfChoice("from", page, DEFAULT_RANGE, now)).toEqual({ kind: "from", seq: 1 });
		const dates = rangeOfChoice("dates", page, DEFAULT_RANGE, now);
		expect(dates.kind === "dates" && Date.parse(dates.to) - Date.parse(dates.from)).toBe(86_400_000);
		// A choice already made keeps what it was.
		expect(rangeOfChoice("thread", page, { kind: "thread", seq: 5 }, now)).toEqual({ kind: "thread", seq: 5 });
		expect(rangeReady({ kind: "selected", seqs: [] })).toBe(false);
		expect(rangeReady(dates)).toBe(true);
	});
	test("parse refuses what is not a range", () => {
		expect(parseRange({ kind: "recent", count: 20 })).toEqual({ kind: "recent", count: 20 });
		expect(parseRange({ kind: "recent", count: 0 })).toBeNull();
		expect(parseRange({ kind: "selected", seqs: [] })).toBeNull();
		expect(parseRange({ kind: "dates", from: "x", to: "y" })).toBeNull();
		expect(parseRange("recent")).toBeNull();
	});
});
