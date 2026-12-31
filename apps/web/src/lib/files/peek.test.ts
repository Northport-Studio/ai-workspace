// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { FileCopy } from "@yard/shared/contract";
import { toRow } from "./listing.ts";
import { folderCount, folderSummary, treeRows } from "./peek.ts";
import { objectGroups } from "./project-objects.svelte.ts";
import { folderSync, syncMachines, syncStatus } from "./sync.ts";

const entry = (path: string, dir = false) => toRow({ path, name: path.split("/").at(-1)!, dir, size: 1, mtimeMs: 1 });

describe("folder peek", () => {
	test("a folder's summary names its first folders, else counts its files", () => {
		expect(folderSummary([entry("a/logo", true), entry("a/icons", true), entry("a/x.txt")])).toBe("icons, logo · 1 file");
		expect(folderSummary(["d", "c", "b", "a"].map((n) => entry(`f/${n}`, true)))).toBe("a, b, c, …");
		expect(folderSummary([entry("p/a.png"), entry("p/b.jpg")])).toBe("2 images");
		expect(folderSummary([entry("p/a.png"), entry("p/b.md")])).toBe("2 files");
		expect(folderSummary([entry("p/.env")])).toBe("Empty");
		expect(folderSummary([entry("p/.env")], true)).toBe("1 file");
		expect(folderCount([entry("p/.env"), entry("p/a")])).toBe(1);
	});

	test("expanded folders show their entries under them, one level deeper", () => {
		const rows = [entry("a", true), entry("b.md")];
		const children = { a: [entry("a/z.md"), entry("a/inner", true), entry("a/.hidden")], "a/inner": [entry("a/inner/x.md")] };
		const sort = { key: "name", dir: "asc" } as const;
		expect(treeRows(rows, new Set(), children, false, sort).map((r) => r.path)).toEqual(["a", "b.md"]);
		const open = treeRows(rows, new Set(["a", "a/inner"]), children, false, sort);
		expect(open.map((r) => [r.path, r.depth])).toEqual([
			["a", 0],
			["a/inner", 1],
			["a/inner/x.md", 2],
			["a/z.md", 1],
			["b.md", 0],
		]);
		expect(treeRows(rows, new Set(["a"]), children, true, sort).some((r) => r.path === "a/.hidden")).toBe(true);
	});
});

const copy = (state: FileCopy["state"], over: Partial<FileCopy> = {}): FileCopy => ({ machineId: state, name: state, role: "primary", home: false, online: true, state, label: state, ...over });

describe("sync", () => {
	test("a folder's state over its copies", () => {
		expect(folderSync([])).toBeNull();
		expect(folderSync([copy("on_demand"), copy("full")])?.label).toBe("Synced");
		expect(folderSync([copy("catching_up"), copy("on_demand")])?.where).toBe("sync");
		expect(folderSync([copy("offline")])?.where).toBe("off");
		expect(folderSync([copy("on_demand")])?.where).toBe("cloud");
		expect(syncStatus([copy("full"), copy("on_demand")])).toBe("Synced · 2 machines");
		expect(syncStatus([copy("full")])).toBe("Synced · 1 machine");
	});

	test("machines list the home first", () => {
		const machines = syncMachines([copy("on_demand", { name: "Laptop", role: "on_demand" }), copy("full", { name: "Studio", home: true })]);
		expect(machines.map((m) => [m.name, m.icon, m.primary])).toEqual([
			["Studio", "monitor", true],
			["Laptop", "laptop", false],
		]);
	});
});

describe("yard objects", () => {
	test("counts each kind, leaving out deleted ones", () => {
		const groups = objectGroups(
			[
				{ bundleKind: "doc", deleted: false },
				{ bundleKind: "doc", deleted: true },
				{ bundleKind: "item", deleted: false },
			],
			2,
			(app) => `/o/p/${app}`,
			"/o/p/files/repos",
		);
		expect(groups.map((g) => [g.label, g.count, g.href])).toEqual([
			["docs", 1, "/o/p/docs"],
			["prototypes", 0, "/o/p/prototypes"],
			["items", 1, "/o/p/items"],
			["automations", 0, "/o/p/automations"],
			["repos", 2, "/o/p/files/repos"],
		]);
	});
});

describe("meta files and the toolbar's chips", () => {
	test("a bundle's checked file names its schema", async () => {
		const { inYard, metaFileOf } = await import("./meta-file.ts");
		expect(metaFileOf(".yard/items/SHED-41.item/.meta/item.json")).toEqual({ kind: "item", bundle: ".yard/items/SHED-41.item", file: ".meta/item.json", schema: "yard/item@1", meta: true });
		expect(metaFileOf(".yard/docs/plan.ydoc/index.md")?.meta).toBe(false);
		expect(metaFileOf("docs/notes.md")).toBeNull();
		expect(inYard(".yard/report.md")).toBe(true);
		expect(inYard("docs/.yard")).toBe(false);
	});

	test("chips write the words the field reads", async () => {
		const { chipsOf, searchText, withKind, withModified, withSearch, withStarred, selectedText } = await import("./toolbar.ts");
		const typed = withKind("logo", "doc");
		expect(typed).toBe("logo kind:doc");
		expect(chipsOf(typed).kind).toBe("Docs");
		expect(withKind(typed, null)).toBe("logo");
		expect(chipsOf(withModified(typed, "week")).modified).toBe("This week");
		expect(chipsOf(withStarred("", true)).starred).toBe(true);
		expect(searchText("logo kind:doc is:starred")).toBe("logo");
		expect(withSearch("old kind:doc", "new words")).toBe("new words kind:doc");
		expect(selectedText(1, 12)).toBe("1 of 12 selected");
		expect(selectedText(0, 12)).toBeNull();
	});

	test("Attached to: the items linked by an attach, once each", async () => {
		const { attachedOf } = await import("./provenance.svelte.ts");
		const hit = (id: string, key: string | null) => ({ id, kind: "item", title: "Hero", key });
		expect(
			attachedOf([
				{ relation: "attached", object: hit("o1", "SHED-41") },
				{ relation: "mentions", object: hit("o2", "SHED-2") },
				{ relation: "attached", object: hit("o1", "SHED-41") },
			]),
		).toEqual([{ id: "o1", kind: "item", label: "SHED-41" }]);
	});
});
