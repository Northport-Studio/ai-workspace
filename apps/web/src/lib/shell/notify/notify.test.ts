// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NotificationDto } from "#lib/state/notifications.svelte.ts";
import { Toasts, TOASTS_SHOWN } from "#lib/state/toasts.svelte.ts";
import type { Clock } from "#lib/state/countdown.ts";
import { BELL_MAX, groupNotifications } from "./bell.ts";

const note = (id: string, over: Partial<NotificationDto> = {}): NotificationDto => ({
	id,
	kind: "done",
	title: id,
	body: "",
	href: `/acme/p1/runs/${id}`,
	readAt: null,
	settledAt: null,
	createdAt: "2026-10-13T09:00:00.000Z",
	...over,
});

describe("bell", () => {
	test("groups by the page they point at, newest first, worst kind, unread if any is", () => {
		const groups = groupNotifications([
			note("a", { href: "/acme/p1/runs/r1", createdAt: "2026-10-13T09:00:00.000Z", readAt: "2026-10-13T09:01:00.000Z" }),
			note("b", { href: "/acme/p1/runs/r1?tab=log", kind: "error", createdAt: "2026-10-13T09:05:00.000Z" }),
			note("c", { href: "/acme/p1/items/i1", createdAt: "2026-10-13T09:10:00.000Z", readAt: "2026-10-13T09:11:00.000Z" }),
		]);
		expect(groups.map((g) => [g.href, g.count, g.kind, g.unread])).toEqual([
			["/acme/p1/items/i1", 1, "done", false],
			// Opened at the newest one's link.
			["/acme/p1/runs/r1?tab=log", 2, "error", true],
		]);
		expect(groups[1]!.id).toBe("b");
		expect(groups[1]!.ids.sort()).toEqual(["a", "b"]);
		expect(groups[1]!.unreadIds).toEqual(["b"]);
	});

	test("only the newest 20 are read", () => {
		const items = Array.from({ length: 30 }, (_, i) => note(`n${i}`, { createdAt: new Date(Date.UTC(2026, 9, 13, 9, i)).toISOString() }));
		const groups = groupNotifications(items);
		expect(groups).toHaveLength(BELL_MAX);
		expect(groups[0]!.id).toBe("n29");
		expect(groups.some((g) => g.id === "n9")).toBe(false);
	});
});

function fakeClock() {
	let now = 0;
	let next = 0;
	const timers = new Map<number, { at: number; run: () => void }>();
	const clock: Clock = {
		now: () => now,
		setTimeout: (run, ms) => {
			timers.set(++next, { at: now + ms, run });
			return next;
		},
		clearTimeout: (h) => void timers.delete(h as number),
	};
	return {
		clock,
		advance(ms: number) {
			now += ms;
			for (const [id, t] of [...timers]) {
				if (t.at <= now) {
					timers.delete(id);
					t.run();
				}
			}
		},
	};
}

describe("toast queue", () => {
	test("at most three are shown; the rest wait, and their time starts when they show", () => {
		const { clock, advance } = fakeClock();
		const toasts = new Toasts(clock);
		for (const t of ["one", "two", "three", "four", "five"]) toasts.show(t, "default", undefined, 1000);
		expect(TOASTS_SHOWN).toBe(3);
		expect(toasts.shown.map((t) => t.text)).toEqual(["one", "two", "three"]);
		expect(toasts.queued).toHaveLength(5);
		advance(1000);
		// The first three timed out; the two waiting were paused, so they show now with their time ahead.
		expect(toasts.shown.map((t) => t.text)).toEqual(["four", "five"]);
		advance(1000);
		expect(toasts.shown).toEqual([]);
	});

	test("dismissing one lets the next in", () => {
		const { clock } = fakeClock();
		const toasts = new Toasts(clock);
		const ids = ["a", "b", "c", "d"].map((t) => toasts.show(t));
		toasts.dismiss(ids[1]!);
		expect(toasts.shown.map((t) => t.text)).toEqual(["a", "c", "d"]);
	});

	test("while the shell's host draws them, the root toaster draws none", () => {
		const toasts = new Toasts(fakeClock().clock);
		toasts.show("hi");
		const release = toasts.host();
		expect(toasts.items).toEqual([]);
		expect(toasts.shown).toHaveLength(1);
		release();
		release();
		expect(toasts.items).toHaveLength(1);
	});
});
