// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { DEFAULT_COMMANDS } from "./defaults.ts";
import { canonical, conflicts, evalWhen, KeyMatcher, SEQUENCE_MS, whenNames, type KeyBinding } from "./keys.ts";

const press = (key: string, at = 0, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
	key,
	code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key,
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	timeStamp: at,
	...mods,
});

describe("when", () => {
	const on = (...names: string[]) => (n: string) => names.includes(n);
	test("names, !, && and || (&& binds tighter)", () => {
		expect(evalWhen(undefined, on())).toBe(true);
		expect(evalWhen("project", on("project"))).toBe(true);
		expect(evalWhen("project", on())).toBe(false);
		expect(evalWhen("!typing", on())).toBe(true);
		expect(evalWhen("project && !typing", on("project", "typing"))).toBe(false);
		expect(evalWhen("desktop || project && org", on("project", "org"))).toBe(true);
		expect(evalWhen("desktop || project && org", on("project"))).toBe(false);
		expect(whenNames("org && !terminal || desktop")).toEqual(["org", "terminal", "desktop"]);
	});
});

describe("conflicts", () => {
	test("the shell's table has none within a context", () => {
		const bindings = DEFAULT_COMMANDS.filter((c) => c.keys).map((c) => ({ id: c.id, keys: c.keys!, when: c.when }));
		expect(conflicts(bindings)).toEqual([]);
	});

	test("the same combination twice, written two ways, in one context", () => {
		const b: KeyBinding[] = [
			{ id: "a", keys: ["Mod+Shift+P"] },
			{ id: "b", keys: ["Shift+Mod+p"] },
			{ id: "c", keys: ["Mod+Shift+P"], when: "canvas" },
		];
		expect(canonical("Shift+Mod+p")).toBe("mod+shift+p");
		expect(conflicts(b)).toEqual([{ keys: "mod+shift+p", when: "", ids: ["a", "b"] }]);
	});

	test("a single key that starts a sequence", () => {
		expect(conflicts([{ id: "g", keys: ["G"] }, { id: "gi", keys: ["G I"] }])).toEqual([{ keys: "g", when: "", ids: ["g", "gi"] }]);
	});
});

describe("matcher", () => {
	const b: KeyBinding[] = [
		{ id: "palette", keys: ["Mod+K"] },
		{ id: "inbox", keys: ["G I"] },
		{ id: "settings", keys: ["G S"] },
		{ id: "compose", keys: ["C"] },
	];

	test("a combination runs its command, newest binding first", () => {
		const m = new KeyMatcher(SEQUENCE_MS, true);
		expect(m.press(press("k", 0, { metaKey: true }), b)).toEqual({ kind: "run", id: "palette" });
		expect(m.press(press("k", 0, { metaKey: true }), [...b, { id: "newer", keys: ["Mod+K"] }])).toEqual({ kind: "run", id: "newer" });
		expect(m.press(press("x"), b)).toBeNull();
	});

	test("a sequence: the first key waits, the second runs it", () => {
		const m = new KeyMatcher(SEQUENCE_MS, true);
		expect(m.press(press("g", 0), b)).toEqual({ kind: "pending" });
		expect(m.pending).toBe(true);
		expect(m.press(press("Shift", 100), b)).toEqual({ kind: "pending" });
		expect(m.press(press("i", 200), b)).toEqual({ kind: "run", id: "inbox" });
		expect(m.pending).toBe(false);
	});

	test("a sequence times out after 1s; the late key is a key of its own", () => {
		const m = new KeyMatcher(SEQUENCE_MS, true);
		expect(SEQUENCE_MS).toBe(1000);
		m.press(press("g", 0), b);
		expect(m.press(press("c", 1001), b)).toEqual({ kind: "run", id: "compose" });
		m.press(press("g", 0), b);
		expect(m.press(press("s", 1000), b)).toEqual({ kind: "run", id: "settings" });
	});

	test("a wrong second key ends the wait", () => {
		const m = new KeyMatcher(SEQUENCE_MS, true);
		m.press(press("g", 0), b);
		expect(m.press(press("x", 10), b)).toBeNull();
		expect(m.press(press("i", 20), b)).toBeNull();
	});

	test("bindings the caller cannot use now are skipped", () => {
		const m = new KeyMatcher(SEQUENCE_MS, true);
		expect(m.press(press("c"), b, (x) => x.id !== "compose")).toBeNull();
		expect(m.press(press("g"), b, (x) => x.id !== "inbox" && x.id !== "settings")).toBeNull();
	});

	test("Ctrl is the Control key on a Mac, and Mod's off one", () => {
		const t: KeyBinding[] = [{ id: "bottom", keys: ["Ctrl+`"] }];
		expect(new KeyMatcher(SEQUENCE_MS, true).press(press("`", 0, { ctrlKey: true }), t)).toEqual({ kind: "run", id: "bottom" });
		expect(new KeyMatcher(SEQUENCE_MS, true).press(press("`", 0, { metaKey: true }), t)).toBeNull();
		expect(new KeyMatcher(SEQUENCE_MS, false).press(press("`", 0, { ctrlKey: true }), t)).toEqual({ kind: "run", id: "bottom" });
	});
});
