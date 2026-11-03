// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { OpenTabs, readTabs, tabOf } from "./tabs.svelte.ts";

// The class's fields are runes, which only the Svelte compiler turns into signals; here plain values do.
const plain = <T>(value: T) => value;
Object.assign(globalThis, { $state: Object.assign(plain, { raw: plain }) });

describe("tabs", () => {
	test("an address stands for its tab; Home has none", () => {
		expect(tabOf("/")).toBeNull();
		expect(tabOf("/c/fix-it?tab=files")?.key).toBe("project:fix-it");
		expect(tabOf("/docs/d1")?.ref?.kind).toBe("doc");
		expect(tabOf("/docs/new")).toBeNull();
		expect(tabOf("/files?path=src/a.ts")?.key).toBe("file:src/a.ts");
		expect(tabOf("/monitors/flows/1")?.key).toBe("page:monitors");
	});

	test("what is stored is read safely", () => {
		for (const raw of [null, "nonsense", "1", "{}", '{"tabs":3}']) expect(readTabs(raw).tabs).toEqual([]);
		const { tabs } = readTabs(JSON.stringify({ tabs: [{ key: "a", label: "A", href: "/c/a" }, { key: "b", label: "B", href: "//evil.example" }, { key: 3 }] }));
		expect(tabs.map((tab) => tab.key)).toEqual(["a"]);
	});

	describe("preview tabs", () => {
		const opened = (list: OpenTabs) => list.tabs.map((tab) => `${tab.key}${tab.preview ? " (preview)" : ""}`);

		test("passing through leaves one tab, in the same spot", () => {
			const list = new OpenTabs("u", "w");
			list.visit("/c/a");
			list.keep("project:a");
			list.visit("/c/b");
			list.visit("/docs/d");
			list.visit("/monitors");
			expect(opened(list)).toEqual(["project:a", "page:monitors (preview)"]);
			list.visit("/c/a");
			list.visit("/insights");
			expect(opened(list)).toEqual(["project:a", "page:insights (preview)"]);
			expect(list.active).toBe("page:insights");
		});

		test("coming back to a preview, or going Home, keeps it a preview", () => {
			const list = new OpenTabs("u", "w");
			list.visit("/c/a");
			list.visit("/");
			list.visit("/c/a?tab=files");
			expect(opened(list)).toEqual(["project:a (preview)"]);
			expect(list.tabs[0]?.href).toBe("/c/a?tab=files");
		});

		test("kept before its address arrives, it opens as a tab that stays", () => {
			const list = new OpenTabs("u", "w");
			list.visit("/c/a");
			list.made("project:b");
			list.visit("/c/b");
			list.visit("/c/c");
			expect(opened(list)).toEqual(["project:a", "project:b", "project:c (preview)"]);
		});

		test("moving a tab keeps it", () => {
			const list = new OpenTabs("u", "w");
			list.visit("/c/a");
			list.keep("project:a");
			list.visit("/c/b");
			list.move("project:b", "project:a");
			expect(opened(list)).toEqual(["project:b", "project:a"]);
		});

		test("tabs stored before previews existed stay", () => {
			expect(readTabs(JSON.stringify({ tabs: [{ key: "a", label: "A", href: "/c/a" }] })).tabs[0]?.preview).toBeUndefined();
		});
	});
});
