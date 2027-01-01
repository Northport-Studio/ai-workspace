// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { CommandRegistry, typedChord } from "./registry.svelte.ts";

test("only chords stay bound in a text field (G S must not eat a typed g)", () => {
	expect(typedChord("Mod+,")).toBe(true);
	expect(typedChord("Escape")).toBe(true);
	expect(typedChord("G S")).toBe(false);
	expect(typedChord("?")).toBe(false);
});

const key = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}, timeStamp = 0) => {
	const e = { key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, timeStamp, isComposing: false, target: null, prevented: false, stopped: false, ...mods } as unknown as KeyboardEvent & { prevented: boolean; stopped: boolean };
	Object.assign(e, { preventDefault: () => ((e as { prevented: boolean }).prevented = true), stopPropagation: () => ((e as { stopped: boolean }).stopped = true) });
	return e;
};

describe("command registry", () => {
	test("register, run, and take away", () => {
		const r = new CommandRegistry({ mac: true });
		let ran = 0;
		const off = r.register({ id: "hello", title: "Hello", group: "General", run: () => void ran++ });
		expect(r.run("hello")).toBe(true);
		expect(ran).toBe(1);
		off();
		expect(r.run("hello")).toBe(false);
		expect(r.get("hello")).toBeUndefined();
	});

	test("a table command does nothing, and is not listed, until it is provided; the newest provider wins", () => {
		const r = new CommandRegistry({ mac: true, defaults: [{ id: "ask", title: "Ask", group: "Objects", keys: ["Mod+J"] }] });
		expect(r.available("ask")).toBe(false);
		expect(r.listing).toEqual([]);
		const e = key("j", { metaKey: true });
		expect(r.handle(e)).toBe(false);
		expect((e as unknown as { prevented: boolean }).prevented).toBe(false);
		const calls: string[] = [];
		const a = r.provide("ask", () => void calls.push("a"));
		const b = r.provide("ask", () => void calls.push("b"));
		expect(r.listing).toEqual([{ group: "Objects", items: [{ id: "ask", label: "Ask", keys: "⌘J" }] }]);
		expect(r.handle(key("j", { metaKey: true }))).toBe(true);
		b();
		r.run("ask");
		a();
		expect(calls).toEqual(["b", "a"]);
		expect(r.available("ask")).toBe(false);
	});

	test("a handler may answer false to pass to the one before", () => {
		const r = new CommandRegistry({ mac: true, defaults: [{ id: "x", title: "X", group: "G" }] });
		const calls: string[] = [];
		r.provide("x", () => void calls.push("older"));
		r.provide("x", () => (calls.push("newer"), false));
		r.run("x");
		expect(calls).toEqual(["newer", "older"]);
	});

	test("when contexts: entered, counted and left", () => {
		const r = new CommandRegistry({ mac: true, defaults: [{ id: "files", title: "Go to file", group: "G", keys: ["Mod+O"], when: "project && !typing" }] });
		r.provide("files", () => {});
		expect(r.available("files")).toBe(false);
		const one = r.enter("project");
		const two = r.enter("project");
		expect(r.available("files")).toBe(true);
		one();
		one();
		expect(r.active("project")).toBe(true);
		two();
		expect(r.available("files")).toBe(false);
	});

	test("sequences through handle: G then I", () => {
		const r = new CommandRegistry({ mac: true, defaults: [{ id: "go.inbox", title: "Inbox", group: "Go to", keys: ["G I"] }] });
		let went = false;
		r.provide("go.inbox", () => void (went = true));
		expect(r.handle(key("g", {}, 0))).toBe(true);
		expect(went).toBe(false);
		expect(r.handle(key("i", {}, 500))).toBe(true);
		expect(went).toBe(true);
	});

	test("late commands: not in the capture pass; newest first, a false answer passes to the next; a taken key only reaches whileTyping ones", () => {
		const r = new CommandRegistry({
			mac: true,
			defaults: [
				{ id: "older", title: "Older", group: "G", keys: ["Escape"], late: true, whileTyping: true },
				{ id: "newer", title: "Newer", group: "G", keys: ["Escape"], late: true, whileTyping: true, keyOnly: true },
				{ id: "letter", title: "Letter", group: "G", keys: ["N"], late: true },
			],
		});
		const calls: string[] = [];
		r.provide("older", () => void calls.push("older"));
		r.provide("newer", () => (calls.push("newer"), false));
		r.provide("letter", () => void calls.push("letter"));
		expect(r.handle(key("Escape"))).toBe(false);
		const esc = key("Escape");
		expect(r.handleLate(esc)).toBe(true);
		expect((esc as unknown as { prevented: boolean }).prevented).toBe(true);
		expect(calls).toEqual(["newer", "older"]);
		const taken = Object.assign(key("n"), { defaultPrevented: true });
		expect(r.handleLate(taken)).toBe(false);
		expect(r.handleLate(key("n"))).toBe(true);
		expect(r.runnable.map((c) => c.id)).toEqual(["older", "letter"]);
		expect(r.listing[0]!.items.map((i) => i.id)).toEqual(["older", "newer", "letter"]);
	});

	test("the runnable list has each id once, newest registration, in table order", () => {
		const r = new CommandRegistry({ mac: true, defaults: [{ id: "a", title: "A", group: "G" }, { id: "b", title: "B", group: "G" }] });
		r.provide("a", () => {});
		r.provide("b", () => {});
		r.register({ id: "a", title: "A again", group: "G" });
		expect(r.runnable.map((c) => c.title)).toEqual(["B", "A again"]);
	});
});
