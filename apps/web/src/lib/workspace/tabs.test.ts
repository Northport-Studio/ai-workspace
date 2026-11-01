// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readTabs, tabOf } from "./tabs.svelte.ts";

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
});
