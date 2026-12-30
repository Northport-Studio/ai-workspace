// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ObjectSearchHit, Project } from "@yard/shared/contract";
import { GlobalPalette, scopeHref } from "./palette.svelte.ts";
import { CommandRegistry } from "./registry.svelte.ts";

const project = (key: string, name: string): Project => ({ id: `prj_${key}`, orgId: "org_1", slug: key.toLowerCase(), name, key, colour: "blue" as Project["colour"], itemSeq: 0, migrationState: "live", createdAt: "" });
const hit = (id: string, kind: string, title: string): ObjectSearchHit => ({ id, kind, refId: id, projectId: null, projectKey: "SHED", title, path: null, key: null, updatedAt: "" });

function setup() {
	const registry = new CommandRegistry({ mac: true });
	let ran = "";
	registry.register([
		{ id: "sidebar.toggle", title: "Toggle sidebar", group: "View", keys: ["Mod+\\"], run: () => void (ran = "sidebar") },
		{ id: "pane.splitRight", title: "Split right", group: "Panes", run: () => void (ran = "split") },
	]);
	const asked: { q: string; kinds?: string; project?: string }[] = [];
	const went: string[] = [];
	const store = new Map<string, string>();
	const p = new GlobalPalette({
		registry,
		search: async (_org, q, opts) => {
			asked.push({ q, kinds: opts.kinds, project: opts.project });
			return opts.kinds === "item" ? [hit("obj_i", "item", "Fix the shed door")] : [hit("obj_d", "doc", `Doc about ${q}`)];
		},
		projects: async () => [project("SHED", "Garden shed"), project("MOON", "Moon base")],
		goto: (href) => void went.push(href),
		storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
		debounce: 0,
	});
	p.context = { org: "acme", project: "SHED", path: "/acme/SHED/items/SHED-4" };
	return { p, asked, went, ran: () => ran };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

describe("global palette", () => {
	test("commands mode lists what can run, with keys, and runs it", () => {
		const { p, ran } = setup();
		p.show("commands");
		expect(p.items.map((i) => [i.label, i.shortcut])).toEqual([["Toggle sidebar", "⌘\\"], ["Split right", undefined]]);
		p.setQuery("splt");
		expect(p.items.map((i) => i.label)).toEqual(["Split right"]);
		p.select(p.items[0]!.id);
		expect(ran()).toBe("split");
		expect(p.open).toBe(false);
	});

	test("a prefix in search mode switches mode: > commands, # items, @ people", async () => {
		const { p, asked } = setup();
		p.show();
		p.setQuery(">tog");
		expect(p.mode).toBe("commands");
		expect(p.query).toBe("tog");
		p.setScope(null);
		p.setQuery("#door");
		expect(p.mode).toBe("items");
		await settle();
		expect(asked.at(-1)).toEqual({ q: "door", kinds: "item", project: undefined });
		expect(p.items.map((i) => [i.label, i.group])).toEqual([["Fix the shed door", "Items"]]);
		p.setScope(null);
		p.setQuery("@al");
		expect(p.mode).toBe("people");
		await settle();
		expect(asked.at(-1)?.kinds).toBe("person,agent");
	});

	test("projects mode switches the scope of the address", async () => {
		const { p, went } = setup();
		p.show("projects");
		await settle();
		expect(p.items.map((i) => [i.label, i.type])).toEqual([["All projects", undefined], ["Garden shed", "Current"], ["Moon base", "MOON"]]);
		p.setQuery("moon");
		p.select(p.items[0]!.id);
		expect(went).toEqual(["/acme/MOON/items"]);
	});

	test("files mode searches files of the project in view, as finder groups", async () => {
		const { p, asked } = setup();
		p.show("files");
		await settle();
		expect(asked.at(-1)).toMatchObject({ kinds: "file", project: "SHED" });
		expect(p.groups[0]?.title).toBe("Files in SHED");
	});

	test("search mode: commands and projects first, then what the search found; an opened object is recent", async () => {
		const { p, went } = setup();
		p.show();
		p.setQuery("shed");
		await settle();
		const groups = p.items.map((i) => i.group);
		expect(groups).toContain("Projects");
		expect(groups.at(-1)).toBe("Docs");
		p.select("obj:obj_d");
		expect(went).toEqual(["/acme/SHED/docs/obj_d"]);
		p.show();
		expect(p.items[0]).toMatchObject({ id: "obj:obj_d", group: "Recent" });
	});

	test("rows from another source are listed in search mode and told the query", () => {
		const { p } = setup();
		let told = "";
		let picked = false;
		p.addSource({ id: "ws", query: (q) => (told = q), rows: () => [{ id: "1", label: `Workspace row ${told}`, group: "Workspace", run: () => (picked = true) }] });
		p.show();
		p.setQuery("x");
		expect(told).toBe("x");
		expect(p.items.some((i) => i.id === "src:ws:1" && i.label === "Workspace row x")).toBe(true);
		p.select("src:ws:1");
		expect(picked).toBe(true);
	});

	test("scopeHref keeps the app and drops the object", () => {
		expect(scopeHref("/acme/SHED/items/SHED-4", "acme", "MOON")).toBe("/acme/MOON/items");
		expect(scopeHref("/acme/SHED", "acme", "all")).toBe("/acme/all");
		expect(scopeHref("/acme/w/garden", "acme", "all")).toBe("/acme/all");
		expect(scopeHref("/acme/inbox", "acme", "MOON")).toBe("/acme/inbox?project=MOON");
	});
});
