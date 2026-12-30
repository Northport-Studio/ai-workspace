import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { blocksMap, edgesMap, noteFragmentName, readBlocks, readEdges, settingsMap } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { tempDir } from "@yard/shared/testing";
import * as Y from "yjs";
import { canvasBundle, canvasSlug, itemCanvasBundle, migrateCanvasesToYcanvas, type CanvasSource, type YcanvasTarget } from "./canvas-to-ycanvas.ts";

/** Live canvases saved on disk, as `doc/live-store.ts` keeps them: what `save` wrote is what a reload finds. */
function target(home = tempDir("yard-ycanvas-")) {
	const file = (bundle: string) => join(home, ".yard/runtime/docs/ycanvas", `${bundle.replaceAll("/", "%2F")}.ybin`);
	const open = new Map<string, Y.Doc>();
	const store: YcanvasTarget & { home: string; reload(bundle: string): Y.Doc } = {
		home,
		has: (bundle) => existsSync(file(bundle)),
		doc: (bundle) => {
			let doc = open.get(bundle);
			if (!doc) {
				doc = new Y.Doc();
				if (existsSync(file(bundle))) Y.applyUpdate(doc, readFileSync(file(bundle)));
				open.set(bundle, doc);
			}
			return doc;
		},
		save: (bundle) => {
			mkdirSync(join(home, bundle), { recursive: true });
			mkdirSync(dirname(file(bundle)), { recursive: true });
			writeFileSync(file(bundle), Y.encodeStateAsUpdate(store.doc(bundle)));
		},
		reload: (bundle) => {
			const doc = new Y.Doc();
			Y.applyUpdate(doc, readFileSync(file(bundle)));
			return doc;
		},
	};
	return store;
}

function canvas(prefix: string) {
	const doc = new Y.Doc();
	doc.transact(() => {
		blocksMap(doc).set(`${prefix}-group`, { id: `${prefix}-group`, type: "context", x: 10, y: 20, w: 400, h: 300, title: "Research", byId: "usr_owner" } as never);
		blocksMap(doc).set(`${prefix}-note`, { id: `${prefix}-note`, type: "note", x: 40, y: 60, w: 240, parent: `${prefix}-group`, by: "Ada", byId: "usr_owner" } as never);
		blocksMap(doc).set(`${prefix}-link`, { id: `${prefix}-link`, type: "link", x: 500, y: 80, w: 240, title: "Spec", url: "https://example.com/spec" } as never);
		edgesMap(doc).set(`${prefix}-edge`, { id: `${prefix}-edge`, from: `${prefix}-note`, to: `${prefix}-link`, label: "cites" } as never);
		settingsMap(doc).set("layout", "free");
		settingsMap(doc).set("docsVersion", 2);
	});
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(`${prefix}-note`)), "# Findings\n\n- keep **ids**\n");
	return doc;
}

function fixture() {
	const sheet = canvas("s");
	const ws = canvas("w");
	const project = canvas("p");
	applyMarkdownToFragment(project.getXmlFragment("spec"), "Spec text\n");
	const sources: CanvasSource[] = [
		{ docId: "sheet:ws_1:sht_1", doc: sheet, bundle: canvasBundle("Planning board") },
		{ docId: "ws:ws_1", doc: ws, bundle: canvasBundle("Workspace") },
		{ docId: "ctr:ws_1:launch", doc: project, bundle: itemCanvasBundle("LAU-1") },
	];
	return { sheet, ws, project, sources };
}

const raw = (doc: Y.Doc) => ({ blocks: blocksMap(doc).toJSON(), edges: edgesMap(doc).toJSON() });

describe("canvas-to-ycanvas", () => {
	test("bundle names", () => {
		expect(canvasBundle("Planning board")).toBe(".yard/canvas/planning-board.ycanvas");
		expect(canvasSlug("main")).toBe("canvas-main");
		expect(itemCanvasBundle("LAU-1")).toBe(".yard/items/LAU-1.item/canvas.ycanvas");
	});

	test("copies blocks, groups, owners, links, connectors and notes; keeps the sources as they were", () => {
		const { sheet, project, sources } = fixture();
		const before = raw(sheet);
		const live = target();
		const result = migrateCanvasesToYcanvas(sources, live);
		expect(result.canvases.map((c) => c.action)).toEqual(["copy", "copy", "copy"]);
		const moved = live.reload(".yard/canvas/planning-board.ycanvas");
		expect(raw(moved)).toEqual(before);
		const note = readBlocks(moved).find((b) => b.id === "s-note")!;
		expect(note).toMatchObject({ x: 40, y: 60, parent: "s-group", byId: "usr_owner" });
		expect(readEdges(moved)).toHaveLength(1);
		expect(fragmentToMarkdown(moved.getXmlFragment(noteFragmentName("s-note")))).toContain("keep **ids**");
		expect(settingsMap(moved).get("layout")).toBe("free");
		expect(settingsMap(moved).has("docsVersion")).toBe(false);
		expect(live.reload(".yard/items/LAU-1.item/canvas.ycanvas").getXmlFragment("spec").toString()).toContain("Spec text");
		expect(existsSync(join(live.home, ".yard/items/LAU-1.item/canvas.ycanvas"))).toBe(true);
		// Nothing is taken from the source.
		expect(raw(sheet)).toEqual(before);
		expect(project.getXmlFragment("spec").length).toBe(1);
	});

	test("idempotent: a second run keeps what the first copied, changing nothing", () => {
		const { sources } = fixture();
		const live = target();
		migrateCanvasesToYcanvas(sources, live);
		const first = Y.encodeStateVector(live.reload(canvasBundle("Workspace")));
		// An edit in the live canvas after the move survives the second run.
		const doc = live.doc(canvasBundle("Workspace"));
		blocksMap(doc).set("w-link", { ...(blocksMap(doc).get("w-link") as object), x: 900 } as never);
		live.save(canvasBundle("Workspace"));
		const again = migrateCanvasesToYcanvas(sources, live);
		expect(again.canvases.map((c) => c.action)).toEqual(["keep", "keep", "keep"]);
		expect(readBlocks(live.reload(canvasBundle("Workspace"))).find((b) => b.id === "w-link")?.x).toBe(900);
		expect(first.length).toBeGreaterThan(0);
	});

	test("dry run says what it would do and writes nothing", () => {
		const { sources } = fixture();
		const live = target();
		const result = migrateCanvasesToYcanvas(sources, live, { dryRun: true });
		expect(result).toMatchObject({ dryRun: true });
		expect(result.canvases.map((c) => c.action)).toEqual(["copy", "copy", "copy"]);
		expect(sources.some((s) => live.has(s.bundle))).toBe(false);
	});

	test("rollback copies live edits back into the source, removing nothing, and can run again", () => {
		const { sheet, sources } = fixture();
		const live = target();
		migrateCanvasesToYcanvas(sources, live);
		const bundle = canvasBundle("Planning board");
		const doc = live.doc(bundle);
		doc.transact(() => {
			blocksMap(doc).set("s-link", { ...(blocksMap(doc).get("s-link") as object), y: 777 } as never);
			blocksMap(doc).set("s-new", { id: "s-new", type: "link", x: 0, y: 0, w: 200, title: "New", url: "https://example.com/new" } as never);
			blocksMap(doc).delete("s-group");
		});
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName("s-note")), "# Findings\n\n- keep **ids**\n- and more\n");
		live.save(bundle);
		const result = migrateCanvasesToYcanvas(sources, live, { rollback: true });
		expect(result.canvases.map((c) => c.action)).toEqual(["restore", "restore", "restore"]);
		expect(readBlocks(sheet).find((b) => b.id === "s-link")?.y).toBe(777);
		expect(blocksMap(sheet).has("s-new")).toBe(true);
		// Deleted in the live canvas, kept in the source.
		expect(blocksMap(sheet).has("s-group")).toBe(true);
		expect(fragmentToMarkdown(sheet.getXmlFragment(noteFragmentName("s-note")))).toContain("and more");
		// The live state is kept for another try.
		expect(migrateCanvasesToYcanvas(sources, live).canvases.map((c) => c.action)).toEqual(["keep", "keep", "keep"]);
	});

	test("skips an empty canvas, the main canvas and a bundle named twice", () => {
		const live = target();
		const result = migrateCanvasesToYcanvas(
			[
				{ docId: "ws:ws_2", doc: new Y.Doc(), bundle: canvasBundle("Empty") },
				{ docId: "ws:ws_3", doc: canvas("m"), bundle: ".yard/canvas/main.ycanvas" },
				{ docId: "sheet:ws_3:a", doc: canvas("a"), bundle: canvasBundle("Twice") },
				{ docId: "sheet:ws_3:b", doc: canvas("b"), bundle: canvasBundle("Twice") },
			],
			live,
		);
		expect(result.canvases.map((c) => c.action)).toEqual(["skip", "skip", "copy", "skip"]);
		expect(readBlocks(live.reload(canvasBundle("Twice"))).map((b) => b.id).sort()).toEqual(["a-group", "a-link", "a-note"]);
	});
});
