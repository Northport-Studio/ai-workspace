// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { NotificationDto } from "./notifications.svelte.ts";

const { NotificationsState } = await import("./notifications.svelte.ts");

const item = (id: string, readAt: string | null = null): NotificationDto => ({ id, kind: "needs_input", title: id, body: "", href: "/", readAt, settledAt: null, createdAt: "2026-10-13T09:00:00.000Z" });

describe("NotificationsState.settled", () => {
	test("marks the matching items settled and read, and lowers the count by the ones that were unread", () => {
		const state = new NotificationsState();
		state.items = [item("a"), item("b", "2026-10-13T09:30:00.000Z"), item("c")];
		state.unread = 2;
		state.settled(["a", "b"], "2026-10-13T10:00:00.000Z");
		expect(state.items.map((n) => [n.id, n.settledAt, n.readAt])).toEqual([
			["a", "2026-10-13T10:00:00.000Z", "2026-10-13T10:00:00.000Z"],
			// A read time the person set stays.
			["b", "2026-10-13T10:00:00.000Z", "2026-10-13T09:30:00.000Z"],
			["c", null, null],
		]);
		expect(state.unread).toBe(1);
	});

	test("ignores unknown ids and ones already settled", () => {
		const state = new NotificationsState();
		state.items = [item("a")];
		state.unread = 1;
		state.settled(["zzz"], "2026-10-13T10:00:00.000Z");
		expect(state.unread).toBe(1);
		expect(state.items[0]!.settledAt).toBeNull();
		state.settled(["a"], "2026-10-13T10:00:00.000Z");
		state.settled(["a"], "2026-10-13T11:00:00.000Z");
		expect(state.unread).toBe(0);
		expect(state.items[0]!.settledAt).toBe("2026-10-13T10:00:00.000Z");
	});
});
