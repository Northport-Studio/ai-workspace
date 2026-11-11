// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { Countdown, type Clock } from "./countdown.ts";
import type { Hotkey } from "#lib/hotkeys.svelte.ts";
import type { ToastAction, ToastEnd } from "./toasts.svelte.ts";
import type * as Module from "./undo-delete.svelte.ts";

/*
 * Undo after a bulk delete: the 10 s window (held while pointed at), Undo by the button or ⌘Z taking back exactly
 * that delete, a held-back delete committed when the window ends, the tab closes or the person leaves, and lists
 * leaving out what waits.
 */

let UndoDeletes: typeof Module.UndoDeletes;
let UNDO_MS: number;

beforeAll(async () => {
	({ UndoDeletes, UNDO_MS } = await import("./undo-delete.svelte.ts"));
});

/** A clock the test moves by hand. */
function fakeClock() {
	let now = 0;
	let timers: { at: number; run: () => void; id: number }[] = [];
	let seq = 0;
	const clock: Clock = {
		now: () => now,
		setTimeout: (run, ms) => {
			const id = ++seq;
			timers.push({ at: now + ms, run, id });
			return id;
		},
		clearTimeout: (id) => void (timers = timers.filter((t) => t.id !== id)),
	};
	const advance = (ms: number) => {
		now += ms;
		for (const timer of timers.filter((t) => t.at <= now)) {
			timers = timers.filter((t) => t !== timer);
			timer.run();
		}
	};
	return { clock, advance };
}

/** Toasts as the app shows them (a held countdown each), recorded. */
function fakeToasts(clock: Clock) {
	const open = new Map<string, { text: string; tone?: string; action?: ToastAction; timer: Countdown; onend?: (how: ToastEnd) => void }>();
	const shown: { text: string; tone?: string; action?: ToastAction }[] = [];
	let seq = 0;
	const close = (id: string, how: ToastEnd) => {
		const toast = open.get(id);
		if (!toast) return;
		toast.timer.cancel();
		open.delete(id);
		toast.onend?.(how);
	};
	return {
		open,
		shown,
		show(text: string, tone?: "default" | "error", action?: ToastAction, ms = 2600, onend?: (how: ToastEnd) => void) {
			const id = `t${++seq}`;
			shown.push({ text, tone, action });
			open.set(id, { text, tone, action, onend, timer: new Countdown(ms, () => close(id, "timeout"), clock) });
			return id;
		},
		act(id: string) {
			const run = open.get(id)?.action?.run;
			close(id, "action");
			run?.();
		},
		dismiss: (id: string) => close(id, "dismiss"),
		hold: (id: string, held: boolean) => (held ? open.get(id)?.timer.pause() : open.get(id)?.timer.resume()),
	};
}

function fakeKeys() {
	const rows: Hotkey[][] = [];
	return {
		rows,
		register(list: Hotkey[]) {
			rows.push(list);
			return () => void rows.splice(rows.indexOf(list), 1);
		},
		press: () => rows.at(-1)?.[0]?.run({} as KeyboardEvent),
	};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

function setup() {
	const { clock, advance } = fakeClock();
	const toasts = fakeToasts(clock);
	const keys = fakeKeys();
	const undos = new UndoDeletes(toasts, keys, true, clock);
	return { advance, toasts, keys, undos };
}

const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;
/** One feedback entry removed from the inbox, offered in its place. */
const inline = (key: string, after: string | null = null) => ({ list: "feedback:ws:inbox", key, after, index: 0, icon: "trash" as const });

describe("Countdown", () => {
	test("ends after its time, and a pause keeps the time left", () => {
		const { clock, advance } = fakeClock();
		let ended = 0;
		const timer = new Countdown(10_000, () => ended++, clock);
		advance(4_000);
		timer.pause();
		advance(60_000);
		expect(ended).toBe(0);
		expect(timer.left).toBe(6_000);
		timer.resume();
		advance(5_999);
		expect(ended).toBe(0);
		advance(1);
		expect(ended).toBe(1);
		expect(timer.done).toBe(true);
	});

	test("cancelled, it never ends", () => {
		const { clock, advance } = fakeClock();
		let ended = 0;
		const timer = new Countdown(100, () => ended++, clock);
		timer.cancel();
		advance(1_000);
		expect(ended).toBe(0);
	});
});

describe("Undo after a bulk delete", () => {
	test("the toast says what went, offers Undo with ⌘Z for 10 s, and binds the key only while it shows", () => {
		const { undos, toasts, keys } = setup();
		undos.offer({ text: "4 files deleted", noun: files, parts: [{ count: 4, undo: () => true }] });
		expect(UNDO_MS).toBe(10_000);
		const [toast] = toasts.shown;
		expect(toast?.text).toBe("4 files deleted");
		expect(toast?.action).toMatchObject({ label: "Undo", icon: "undo", keys: "⌘Z", ariaKeys: "Meta+Z" });
		expect(keys.rows.length).toBe(1);
		expect(undos.waiting).toBe(1);
	});

	test("Undo restores what was deleted, and says so", async () => {
		const { undos, toasts, keys } = setup();
		let restored = 0;
		const id = undos.offer({ text: "2 files deleted", noun: files, parts: [{ count: 2, undo: () => (restored++, true) }] })!;
		toasts.act(id);
		await settle();
		expect(restored).toBe(1);
		expect(toasts.shown.at(-1)?.text).toBe("Restored 2 files");
		expect(keys.rows.length).toBe(0);
	});

	test("⌘Z takes back the newest delete first", async () => {
		const { undos, toasts, keys } = setup();
		const taken: string[] = [];
		undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, undo: () => (taken.push("first"), true) }] });
		undos.offer({ text: "3 files deleted", noun: files, parts: [{ count: 3, undo: () => (taken.push("second"), true) }] });
		keys.press();
		await settle();
		expect(taken).toEqual(["second"]);
		expect(undos.waiting).toBe(1);
		keys.press();
		await settle();
		expect(taken).toEqual(["second", "first"]);
		expect(undos.undoLast()).toBe(false);
		// Only the "Restored" answers are up: no toast offers Undo any more.
		expect([...toasts.open.values()].filter((toast) => toast.action).length).toBe(0);
	});

	test("a held-back delete is hidden at once, and runs only when the 10 s are over", async () => {
		const { undos, advance } = setup();
		const committed: boolean[] = [];
		undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, hides: ["upload:uploads/a.png"], commit: async ({ keepalive }) => (committed.push(keepalive), []) }] });
		expect(undos.isHidden("upload:uploads/a.png")).toBe(true);
		advance(UNDO_MS - 1);
		expect(committed).toEqual([]);
		advance(1);
		await settle();
		expect(committed).toEqual([false]);
		expect(undos.isHidden("upload:uploads/a.png")).toBe(false);
	});

	test("pointing at the toast holds the window", async () => {
		const { undos, toasts, advance } = setup();
		let committed = 0;
		const id = undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, commit: async () => (committed++, []) }] })!;
		advance(9_000);
		toasts.hold(id, true);
		advance(60_000);
		await settle();
		expect(committed).toBe(0);
		toasts.hold(id, false);
		advance(1_000);
		await settle();
		expect(committed).toBe(1);
	});

	test("Undo of a held-back delete only brings it back into the lists: nothing was deleted", async () => {
		const { undos, toasts, advance } = setup();
		let committed = 0;
		const id = undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, hides: ["sheet:s1"], commit: async () => (committed++, []) }] })!;
		toasts.act(id);
		advance(UNDO_MS * 2);
		await settle();
		expect(committed).toBe(0);
		expect(undos.isHidden("sheet:s1")).toBe(false);
		expect(toasts.shown.at(-1)?.text).toBe("Restored 1 file");
	});

	test("dismissing the toast commits at once", async () => {
		const { undos, toasts } = setup();
		let committed = 0;
		const id = undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, commit: async () => (committed++, []) }] })!;
		toasts.dismiss(id);
		await settle();
		expect(committed).toBe(1);
	});

	test("closing the tab commits every waiting delete, with keepalive", async () => {
		const { undos } = setup();
		const committed: boolean[] = [];
		undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, commit: async ({ keepalive }) => (committed.push(keepalive), []) }] });
		undos.offer({ text: "2 files deleted", noun: files, parts: [{ count: 2, commit: async ({ keepalive }) => (committed.push(keepalive), []) }] });
		undos.flush(true);
		await settle();
		expect(committed).toEqual([true, true]);
		expect(undos.waiting).toBe(0);
	});

	test("leaving the workspace commits its deletes; moving inside it does not", async () => {
		const { undos } = setup();
		let committed = 0;
		undos.offer({ text: "1 file deleted", noun: files, scope: "/acme/w/main", parts: [{ count: 1, commit: async () => (committed++, []) }] });
		undos.leave("/acme/w/main/files");
		undos.leave("/acme/w/main");
		await settle();
		expect(committed).toBe(0);
		undos.leave("/acme/w/mainline");
		await settle();
		expect(committed).toBe(1);
	});

	test("what cannot be restored, and what cannot be deleted, is said in the error tone", async () => {
		const { undos, toasts, advance } = setup();
		const id = undos.offer({ text: "3 files deleted", noun: files, parts: [{ count: 2, undo: () => true }, { count: 1, undo: () => false, lostWhy: "its canvas is closed" }] })!;
		toasts.act(id);
		await settle();
		expect(toasts.shown.at(-1)).toMatchObject({ text: "Restored 2 files. 1 file could not be restored: its canvas is closed", tone: "error" });
		undos.offer({ text: "1 file deleted", noun: files, parts: [{ count: 1, hides: ["sheet:x"], commit: async () => [{ title: "Plan", reason: "the runner is offline" }] }] });
		advance(UNDO_MS);
		await settle();
		expect(toasts.shown.at(-1)).toMatchObject({ text: `"Plan" could not be deleted: the runner is offline`, tone: "error" });
		// It comes back into the lists: it is still there.
		expect(undos.isHidden("sheet:x")).toBe(false);
	});

	test("nothing deleted, no toast", () => {
		const { undos, toasts } = setup();
		expect(undos.offer({ text: "0 files deleted", noun: files, parts: [{ count: 0 }] })).toBeNull();
		expect(toasts.shown).toEqual([]);
	});
});

describe("Undo in the removed row (inline)", () => {
	test("shows no toast: the list draws a removed row, and ⌘Z is bound while it waits", () => {
		const { undos, toasts, keys } = setup();
		const id = undos.offer({ text: `"Plan" deleted`, noun: entries, inline: inline("e1"), parts: [{ count: 1, hides: ["feedback:e1"], commit: async () => [] }] })!;
		expect(toasts.shown).toEqual([]);
		expect(undos.inlineFor("feedback:ws:inbox")).toEqual([{ ...inline("e1"), id, text: `"Plan" deleted` }]);
		expect(undos.inlineFor("feedback:ws:archived")).toEqual([]);
		expect(undos.isHidden("feedback:e1")).toBe(true);
		expect(keys.rows.length).toBe(1);
		expect(undos.undoKeys).toEqual({ keys: "⌘Z", ariaKeys: "Meta+Z" });
	});

	test("Undo brings the entry back without deleting it, says nothing, and the row leaves", async () => {
		const { undos, toasts, keys, advance } = setup();
		let committed = 0;
		const id = undos.offer({ text: `"Plan" deleted`, noun: entries, inline: inline("e1"), parts: [{ count: 1, hides: ["feedback:e1"], commit: async () => (committed++, []) }] })!;
		undos.undo(id);
		advance(UNDO_MS * 2);
		await settle();
		expect(committed).toBe(0);
		expect(undos.isHidden("feedback:e1")).toBe(false);
		expect(undos.inline).toEqual([]);
		expect(toasts.shown).toEqual([]);
		expect(keys.rows.length).toBe(0);
	});

	test("the delete runs when the 10 s are over, held while the row is pointed at or focused", async () => {
		const { undos, advance } = setup();
		let committed = 0;
		const id = undos.offer({ text: `"Plan" deleted`, noun: entries, inline: inline("e1"), parts: [{ count: 1, hides: ["feedback:e1"], commit: async () => (committed++, []) }] })!;
		advance(5_000);
		undos.hold(id, "pointer", true);
		undos.hold(id, "focus", true);
		advance(60_000);
		undos.hold(id, "pointer", false);
		advance(60_000);
		await settle();
		expect(committed).toBe(0);
		undos.hold(id, "focus", false);
		advance(4_999);
		await settle();
		expect(committed).toBe(0);
		advance(1);
		await settle();
		expect(committed).toBe(1);
		expect(undos.inline).toEqual([]);
		expect(undos.isHidden("feedback:e1")).toBe(false);
	});

	test("⌘Z takes back the newest, inline or toast, and each Undo only its own", async () => {
		const { undos, keys, toasts } = setup();
		const taken: string[] = [];
		undos.offer({ text: `"A" deleted`, noun: entries, inline: inline("a"), parts: [{ count: 1, undo: () => (taken.push("a"), true) }] });
		undos.offer({ text: "2 files deleted", noun: files, parts: [{ count: 2, undo: () => (taken.push("files"), true) }] });
		const b = undos.offer({ text: `"B" deleted`, noun: entries, inline: inline("b", "a"), parts: [{ count: 1, undo: () => (taken.push("b"), true) }] })!;
		keys.press();
		await settle();
		expect(taken).toEqual(["b"]);
		expect(undos.inline.map((item) => item.key)).toEqual(["a"]);
		undos.undo(b); // already taken back: nothing happens
		keys.press();
		await settle();
		expect(taken).toEqual(["b", "files"]);
		keys.press();
		await settle();
		expect(taken).toEqual(["b", "files", "a"]);
		expect(undos.waiting).toBe(0);
		expect(toasts.shown.map((t) => t.text)).toEqual(["2 files deleted", "Restored 2 files"]);
	});

	test("leaving the workspace commits it; closing the tab commits with keepalive", async () => {
		const { undos } = setup();
		const committed: boolean[] = [];
		const part = () => ({ count: 1, commit: async ({ keepalive }: { keepalive: boolean }) => (committed.push(keepalive), []) });
		undos.offer({ text: `"A" deleted`, noun: entries, scope: "/acme/w/main", inline: inline("a"), parts: [part()] });
		undos.leave("/acme/w/main/feedback");
		await settle();
		expect(committed).toEqual([]);
		undos.leave("/acme/w/other");
		await settle();
		expect(committed).toEqual([false]);
		undos.offer({ text: `"B" deleted`, noun: entries, inline: inline("b"), parts: [part()] });
		undos.flush(true);
		await settle();
		expect(committed).toEqual([false, true]);
		expect(undos.inline).toEqual([]);
	});

	test("a delete that fails names the entry, and it comes back into the list", async () => {
		const { undos, toasts, advance } = setup();
		undos.offer({ text: `"Plan" deleted`, noun: entries, inline: inline("e1"), parts: [{ count: 1, hides: ["feedback:e1"], commit: async () => [{ title: "Plan", reason: "you are offline" }] }] });
		advance(UNDO_MS);
		await settle();
		expect(toasts.shown.at(-1)).toMatchObject({ text: `"Plan" could not be deleted: you are offline`, tone: "error" });
		expect(undos.isHidden("feedback:e1")).toBe(false);
	});
});
