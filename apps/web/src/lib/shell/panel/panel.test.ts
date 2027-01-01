// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Preferences } from "@yard/shared/contract";
import type { Snippet } from "svelte";
import { RIGHT_PANEL, ShellFrame } from "../frame.svelte.ts";
import { shellCrumbs, type CrumbInput } from "./crumbs.ts";
import { menusFrom } from "./menubar.ts";
import { PanelState, type PanelObject } from "./panel.svelte.ts";
import { ChromeSlots } from "./slots.svelte.ts";

function memory() {
	const data = new Map<string, string>();
	return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

function prefs(value: Preferences = {}) {
	return {
		value,
		update(change: Preferences) {
			this.value = { ...this.value, ...change };
		},
		onLoad: () => () => {},
	};
}

function setup(opts: { storage?: ReturnType<typeof memory>; width?: number; app?: string; draft?: (text: string) => void } = {}) {
	const storage = opts.storage ?? memory();
	let app = opts.app ?? "items";
	const frame = new ShellFrame({ prefs: prefs(), storage, width: () => opts.width ?? 1440 });
	const slots = new ChromeSlots();
	const panel = new PanelState({ frame, app: () => app, slots, draft: opts.draft });
	return { storage, frame, slots, panel, go: (next: string) => (app = next) };
}

const object: PanelObject = { id: "o1", kind: "item", title: "Fix login", ref: "item:ENG-1" };
const body = (() => {}) as unknown as Snippet;

describe("right panel", () => {
	test("its width is kept, per app, across a reload", () => {
		const { storage, panel } = setup();
		panel.show();
		panel.setWidth(420);
		panel.setWidth(9000);
		expect(panel.width).toBe(RIGHT_PANEL.max);
		panel.setWidth(420);
		const again = setup({ storage });
		expect(again.panel.open).toBe(true);
		expect(again.panel.width).toBe(420);
		// Another app keeps its own.
		again.go("docs");
		expect(again.panel.open).toBe(false);
		expect(again.panel.width).toBe(RIGHT_PANEL.width);
	});

	test("without an object only Ask is there; with one, its tabs, and a slot's after them", () => {
		const { panel, slots } = setup();
		expect(panel.tabs.map((t) => t.id)).toEqual(["ask"]);
		const clear = panel.setObject(object);
		expect(panel.tabs.map((t) => t.id)).toEqual(["ask", "chat", "inspector", "activity", "comments"]);
		const off = slots.set("mod.x", { tabs: [{ key: "notes", label: "Notes", body }] });
		expect(panel.tabs.at(-1)).toMatchObject({ id: "slot:notes", label: "Notes" });
		off();
		expect(panel.tabs.some((t) => t.id === "slot:notes")).toBe(false);
		clear();
		expect(panel.object).toBe(null);
	});

	test("switching tabs keeps the choice; a tab that is gone falls back to Ask", () => {
		const { panel } = setup();
		const clear = panel.setObject(object);
		panel.select("inspector");
		expect(panel.open).toBe(true);
		expect(panel.tab).toBe("inspector");
		panel.select("comments");
		expect(panel.tab).toBe("comments");
		clear();
		expect(panel.tab).toBe("ask");
	});

	test("Mod+J opens Ask and focuses it; again, it closes; Mod+. opens the chat", () => {
		const { panel } = setup();
		panel.ask();
		expect([panel.open, panel.tab, panel.focusAsk]).toEqual([true, "ask", 1]);
		panel.ask();
		expect(panel.open).toBe(false);
		panel.chatObject();
		expect([panel.open, panel.tab]).toEqual([true, "ask"]);
		panel.setObject(object);
		panel.chatObject();
		expect(panel.tab).toBe("chat");
		panel.chatObject();
		expect(panel.open).toBe(false);
	});

	test("Ask about this drafts the question and opens Ask, focused", () => {
		const drafts: string[] = [];
		const { panel } = setup({ draft: (text) => drafts.push(text) });
		panel.askAbout("About lines 3-4:");
		expect(drafts).toEqual(["About lines 3-4:"]);
		expect([panel.open, panel.tab, panel.focusAsk]).toEqual([true, "ask", 1]);
		panel.askAbout("Again");
		expect(panel.open).toBe(true);
		expect(panel.focusAsk).toBe(2);
	});

	test("a sheet under 900px, a column above", () => {
		expect(setup({ width: 1440 }).panel.sheet).toBe(false);
		expect(setup({ width: 390 }).panel.sheet).toBe(true);
	});

	test("install gives the registry its handlers, and takes them back", () => {
		const { panel } = setup();
		const provided = new Map<string, () => void>();
		const off = panel.install({
			provide: (id: string, run: () => void) => {
				provided.set(id, run);
				return () => provided.delete(id);
			},
			active: () => false,
		} as never);
		expect([...provided.keys()].sort()).toEqual(["ask", "chat.object", "menubar.toggle", "panel.toggle"]);
		provided.get("panel.toggle")!();
		expect(panel.open).toBe(true);
		expect(panel.menuBar(false)).toBe(false);
		provided.get("menubar.toggle")!();
		expect(panel.menuBar(false)).toBe(true);
		off();
		expect(provided.size).toBe(0);
	});
});

describe("breadcrumbs", () => {
	const scopes = [
		{ scope: "all", name: "All projects", hue: null },
		{ scope: "p1", name: "Web", hue: 2 },
		{ scope: "p2", name: "API", hue: 5 },
	];
	const input = (over: Partial<CrumbInput> = {}): CrumbInput => ({
		org: { slug: "acme", name: "Acme" },
		orgs: [
			{ slug: "acme", name: "Acme" },
			{ slug: "other", name: "Other" },
		],
		scopes,
		scope: "p1",
		linkScope: "p1",
		app: "items",
		hrefOf: (app, scope) => `/acme/${scope ?? "all"}/${app}`,
		scopeHref: (scope) => `/acme/${scope}/items`,
		...over,
	});

	test("org, scope and app, each with its siblings; the last is not a link", () => {
		const crumbs = shellCrumbs(input());
		expect(crumbs.map((c) => c.label)).toEqual(["Acme", "Web", "Items"]);
		expect(crumbs[0]!.menu.map((m) => [m.label, m.current])).toEqual([
			["Acme", true],
			["Other", false],
		]);
		expect(crumbs[1]!.menu.map((m) => m.href)).toEqual(["/acme/all/items", "/acme/p1/items", "/acme/p2/items"]);
		expect(crumbs[1]!.menu.find((m) => m.current)?.label).toBe("Web");
		const apps = crumbs[2]!.menu;
		expect(apps.find((m) => m.current)?.label).toBe("Items");
		expect(apps.some((m) => m.label === "Home")).toBe(false);
		expect(crumbs[2]!.href).toBeUndefined();
	});

	test("an object's crumb carries its siblings", () => {
		const crumbs = shellCrumbs(input({ object: { title: "Fix login", siblings: [{ label: "Fix login", href: "/a", current: true }, { label: "Ship it", href: "/b", current: false }] } }));
		expect(crumbs.at(-1)).toMatchObject({ label: "Fix login" });
		expect(crumbs.at(-1)!.menu).toHaveLength(2);
		expect(crumbs.at(-2)!.href).toBe("/acme/p1/items");
	});

	test("one org: no org menu; no scope crumb on the org's own apps", () => {
		const crumbs = shellCrumbs(input({ orgs: [{ slug: "acme", name: "Acme" }], scope: null, app: "inbox" }));
		expect(crumbs[0]!.menu).toEqual([]);
		expect(crumbs.map((c) => c.label)).toEqual(["Acme", "Inbox"]);
	});
});

describe("menu bar", () => {
	test("groups runnable commands by menu, in menu order, with their keys", () => {
		const menus = menusFrom(
			[
				{ id: "shortcuts", title: "Keyboard shortcuts", group: "General", menu: "Help" },
				{ id: "ask", title: "Ask", group: "Objects", menu: "Agent" },
				{ id: "go.settings", title: "Settings", group: "Go to", menu: "Yard" },
				{ id: "file.print", title: "Print", group: "General", menu: "File" },
				{ id: "loose", title: "No menu", group: "General" },
			],
			(id) => (id === "ask" ? "⌘J" : undefined),
		);
		expect(menus.map((m) => m.label)).toEqual(["Yard", "File", "Agent", "Help"]);
		expect(menus[2]!.items[0]).toMatchObject({ id: "ask", label: "Ask", shortcut: "⌘J" });
	});
});

describe("page chrome", () => {
	test("pages add sidebar sections, foot rows, status items and the head; each take-back removes only its own", () => {
		const slots = new ChromeSlots();
		const head = (() => {}) as unknown as Snippet;
		const off = slots.set("page:items", { sections: [{ key: "agents", label: "Agents on Shed", rows: [{ key: "claude", label: "Claude", count: "2 running" }] }], foot: [{ key: "folder", label: "Open folder", icon: "folder" }], items: [{ key: "fail", label: "1 test failing", tone: "err" }], head });
		slots.set("mod-views", { items: [{ key: "m", label: "Mod" }] });
		expect(slots.sections.map((s) => s.label)).toEqual(["Agents on Shed"]);
		expect(slots.foot.map((r) => r.key)).toEqual(["folder"]);
		expect(slots.items.map((i) => i.key)).toEqual(["fail", "m"]);
		expect(slots.head).toBe(head);
		off();
		expect(slots.sections).toEqual([]);
		expect(slots.head).toBeNull();
		expect(slots.items.map((i) => i.key)).toEqual(["m"]);
	});
});
