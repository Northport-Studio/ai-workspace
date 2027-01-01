// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as Module from "./undo.svelte.ts";

/*
 * The one Undo: the stack (undo, redo, a new push clearing redo, the limit, leaving a place), and the system providing
 * ⌘Z / ⌘⇧Z to the registry only while there is something to take back, a waiting delete going first.
 */

let UndoStack: typeof Module.UndoStack;
let UndoSystem: typeof Module.UndoSystem;

beforeAll(async () => {
	({ UndoStack, UndoSystem } = await import("./undo.svelte.ts"));
});

function host() {
	const provided = new Map<string, (args?: unknown) => unknown>();
	return {
		provided,
		provide(id: string, run: (args?: unknown) => unknown) {
			provided.set(id, run);
			return () => void provided.delete(id);
		},
	};
}

function counter() {
	const log: string[] = [];
	return { log, entry: (name: string, ok = true) => ({ label: name, undo: () => (log.push(`undo ${name}`), ok), redo: () => void log.push(`redo ${name}`) }) };
}

describe("UndoStack", () => {
	test("undo takes the newest back, redo does it again", async () => {
		const stack = new UndoStack();
		const { log, entry } = counter();
		stack.push(entry("a"));
		stack.push(entry("b"));
		expect((await stack.undo())?.entry.label).toBe("b");
		expect(stack.canRedo).toBe(true);
		expect((await stack.redo())?.entry.label).toBe("b");
		expect(log).toEqual(["undo b", "redo b"]);
		expect(stack.done.map((e) => e.label)).toEqual(["a", "b"]);
	});

	test("a new push clears what could be redone", async () => {
		const stack = new UndoStack();
		const { entry } = counter();
		stack.push(entry("a"));
		await stack.undo();
		stack.push(entry("c"));
		expect(stack.canRedo).toBe(false);
	});

	test("an undo that fails is not redoable", async () => {
		const stack = new UndoStack();
		const { entry } = counter();
		stack.push(entry("a", false));
		expect((await stack.undo())?.ok).toBe(false);
		expect(stack.canRedo).toBe(false);
		expect(stack.canUndo).toBe(false);
	});

	test("keeps at most `limit` entries, and leaving a place drops its entries", () => {
		const stack = new UndoStack(2);
		stack.push({ label: "1", undo: () => {} });
		stack.push({ label: "2", undo: () => {}, scope: "/o/w/a" });
		stack.push({ label: "3", undo: () => {}, scope: "/o/w/b" });
		expect(stack.done.map((e) => e.label)).toEqual(["2", "3"]);
		stack.leave("/o/w/a/docs");
		expect(stack.done.map((e) => e.label)).toEqual(["2"]);
	});

	test("nothing to undo answers null", async () => {
		expect(await new UndoStack().undo()).toBeNull();
		expect(await new UndoStack().redo()).toBeNull();
	});
});

describe("UndoSystem", () => {
	test("provides undo and redo only while they can do something", async () => {
		const h = host();
		const sys = new UndoSystem();
		sys.connect(h);
		expect(h.provided.size).toBe(0);
		sys.push(counter().entry("a"));
		expect([...h.provided.keys()]).toEqual(["undo"]);
		await sys.undo();
		expect([...h.provided.keys()]).toEqual(["redo"]);
		await sys.redo();
		expect([...h.provided.keys()]).toEqual(["undo"]);
	});

	test("a waiting delete takes ⌘Z first", async () => {
		const h = host();
		const sys = new UndoSystem();
		sys.connect(h);
		const { log, entry } = counter();
		sys.push(entry("a"));
		const off = sys.register([{ run: () => void log.push("delete back") }]);
		await sys.undo();
		expect(log).toEqual(["delete back"]);
		off();
		await sys.undo();
		expect(log).toEqual(["delete back", "undo a"]);
		expect(h.provided.has("undo")).toBe(false);
	});

	test("a waiting row alone provides undo", () => {
		const h = host();
		const sys = new UndoSystem();
		sys.connect(h);
		const off = sys.register([{ run: () => true }]);
		expect(h.provided.has("undo")).toBe(true);
		off();
		expect(h.provided.has("undo")).toBe(false);
	});

	test("push with a toast offers Undo; a failed undo says so", async () => {
		const shown: { text: string; tone?: string; action?: { run: () => void } }[] = [];
		const sys = new UndoSystem();
		sys.connect(host(), { show: (text, tone, action) => (shown.push({ text, tone, action }), String(shown.length)) });
		sys.push({ label: "Linked", undo: () => false }, { toast: true });
		expect(shown[0]?.text).toBe("Linked");
		expect(shown[0]?.action).toBeDefined();
		expect(await sys.undo()).toBe(false);
		expect(shown.at(-1)).toMatchObject({ text: "Could not undo: Linked", tone: "error" });
	});
});
