// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { OpenTabs, pinnedFirst, readTabs, resetScroll, tabOf } from "./tabs.svelte.ts";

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
		// Everything is a tab, so a store entity dropped on a pane (Everything searched to it) has somewhere to go.
		expect(tabOf("/everything?q=Revenue")?.key).toBe("page:everything");
	});

	test("every screen is a tab, a mod's page too, so any of them can go in a pane", () => {
		expect(tabOf("/tickets")).toMatchObject({ key: "page:tickets", label: "Tickets", icon: "puzzle" });
		expect(tabOf("/health-checks")?.label).toBe("Health checks");
		expect(tabOf("/docs")).toMatchObject({ key: "page:docs", label: "Docs" });
		expect(tabOf("/mods")?.key).toBe("page:mods");
		expect(tabOf("/mods/studio?tab=settings")).toMatchObject({ key: "page:mods/studio", label: "Studio" });
		expect(tabOf("/computers")?.key).toBe("page:computers");
		expect(tabOf("/mods/add")?.key).toBe("page:mods");
		// Old addresses that only send you on are not tabs.
		for (const gone of ["/search?q=x", "/git", "/b/board/x", "/terminal", "/c"]) expect(tabOf(gone)).toBeNull();
	});

	test("a conversation is a tab of its own, apart from the Inbox", () => {
		expect(tabOf("/inbox")?.key).toBe("page:inbox");
		expect(tabOf("/inbox?c=cnv_1")).toMatchObject({ key: "conversation:cnv_1", ref: { kind: "conversation", id: "cnv_1" } });
		expect(tabOf("/inbox?c=cnv_2")?.key).not.toBe(tabOf("/inbox?c=cnv_1")?.key);
	});

	test("what is stored is read safely, and tabs stored before previews existed stay", () => {
		for (const raw of [null, "nonsense", "1", "{}", '{"tabs":3}']) expect(readTabs(raw).tabs).toEqual([]);
		const { tabs } = readTabs(JSON.stringify({ tabs: [{ key: "a", label: "A", href: "/c/a" }, { key: "b", label: "B", href: "//evil.example" }, { key: 3 }] }));
		expect(tabs.map((tab) => tab.key)).toEqual(["a"]);
		expect(tabs[0]?.preview).toBeUndefined();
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
	});

	describe("scroll on switching tabs", () => {
		// Just enough of the DOM for `resetScroll`: children by index and the scrolling parts marked `data-scroll`.
		type Fake = { parentNode: Fake | null; childNodes: Fake[]; scrollTop: number; scroll: boolean };
		const node = (scroll: boolean, ...children: Fake[]): Fake => {
			const made: Fake = { parentNode: null, childNodes: children, scrollTop: 0, scroll };
			for (const child of children) child.parentNode = made;
			return made;
		};
		const all = (at: Fake): Fake[] => at.childNodes.flatMap((child) => [child, ...all(child)]);
		const rootOf = (...children: Fake[]) => Object.assign(node(false, ...children), { querySelectorAll: function (this: Fake) { return all(this).filter((each) => each.scroll); } });

		test("a scrolling part the next tab has no place for goes back to the top", () => {
			const plan = node(true);
			const side = node(true);
			const root = rootOf(node(false, plan), side);
			plan.scrollTop = 900;
			side.scrollTop = 40;
			resetScroll(root as unknown as HTMLElement, { "1": 40 });
			expect(plan.scrollTop).toBe(0);
			expect(side.scrollTop).toBe(40);
			resetScroll(root as unknown as HTMLElement);
			expect(side.scrollTop).toBe(0);
		});
	});
});

describe("pinned tabs", () => {
	const keys = (list: OpenTabs) => list.tabs.map((tab) => `${tab.key}${tab.pinned ? " (pinned)" : ""}`);
	const three = () => {
		const list = new OpenTabs("u", "w-pins");
		for (const slug of ["a", "b", "c"]) {
			list.visit(`/c/${slug}`);
			list.keep(`project:${slug}`);
		}
		return list;
	};

	test("a pinned tab moves left of the others and cannot be closed until unpinned", () => {
		const list = three();
		list.pin("project:c", true);
		expect(keys(list)).toEqual(["project:c (pinned)", "project:a", "project:b"]);
		expect(list.close("project:c")).toEqual({ go: false, href: null });
		expect(keys(list)).toContain("project:c (pinned)");
		list.pin("project:c", false);
		list.close("project:c");
		expect(keys(list)).toEqual(["project:a", "project:b"]);
	});

	test("Close others and a preview leave pinned tabs alone", () => {
		const list = three();
		list.pin("project:a", true);
		list.closeOthers("project:b");
		expect(keys(list)).toEqual(["project:a (pinned)", "project:b"]);
		// Passing through opens a preview, which takes the spot of a preview only.
		list.visit("/c/d");
		list.visit("/c/e");
		expect(keys(list)).toEqual(["project:a (pinned)", "project:b", "project:e"]);
	});

	test("moving keeps pinned tabs first, and pins survive a reload", () => {
		const stored = new Map<string, string>();
		const had = (globalThis as { localStorage?: unknown }).localStorage;
		Object.assign(globalThis, { localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) } });
		const list = three();
		list.pin("project:b", true);
		list.move("project:c", "project:b");
		expect(keys(list)[0]).toBe("project:b (pinned)");
		list.flush();
		expect(keys(new OpenTabs("u", "w-pins"))).toEqual(keys(list));
		Object.assign(globalThis, { localStorage: had });
	});

	test("pinnedFirst keeps each group's order", () => {
		expect(pinnedFirst([{ key: "x", label: "", href: "/" }, { key: "y", label: "", href: "/", pinned: true }, { key: "z", label: "", href: "/" }]).map((tab) => tab.key)).toEqual(["y", "x", "z"]);
	});
});
