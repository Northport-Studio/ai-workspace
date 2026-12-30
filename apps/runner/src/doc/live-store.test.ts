import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addBlock, addDoc, pageFragment, settingsMap } from "@yard/shared/canvas";
import { activeMarks, agentsMap, applyMarkdownToFragment, fragmentToMarkdown, ydocMeta, ydocPage } from "@yard/shared/doc";
import type { DocRef } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";
import * as Y from "yjs";
import { DocStore, type DocStoreDeps } from "./store.ts";

const WS = "ws_live000000000000000000000";
const home = tempDir("yard-live-");
const account = { workspaceId: WS, home, uid: 1000, gid: 1000 } as never;
const sent: { ref: DocRef; update: string }[] = [];
const deps: DocStoreDeps = {
	dirFor: () => ({ account, dir: home }),
	chown: () => {},
	commit: async () => null,
	restore: async () => "",
	head: async () => null,
	emitUpdate: (ref, update) => void sent.push({ ref, update }),
	emitDirty: () => {},
	emitHistory: () => {},
	touched: () => {},
	timings: { materializeMs: 10, autosaveMs: 60_000, rescanMs: 60_000, liveMs: 10 },
};
const stores: DocStore[] = [];
const newStore = () => {
	const store = new DocStore(deps);
	stores.push(store);
	return store;
};
afterAll(() => {
	for (const store of stores) store.stop();
});

const wsRef: DocRef = { workspaceId: WS, container: null, sheet: null };
const liveRef = (id: string): DocRef => ({ ...wsRef, live: { kind: "ydoc", id } });
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

async function until(check: () => boolean, ms = 2_000): Promise<void> {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(10);
	}
}

/** A client of the live document: a replica loaded from the runner, its edits sent as `doc.apply` would. */
async function client(store: DocStore, ref: DocRef) {
	const doc = new Y.Doc();
	Y.applyUpdate(doc, Buffer.from((await store.state(ref)).state, "base64"));
	return doc;
}

describe("live docs on the runner", () => {
	const store = newStore();
	let docId = "";

	test("the move copies the page into a document of its own, saved in the runtime dir", async () => {
		const ws = await store.open(wsRef);
		ws.doc.transact(() => {
			settingsMap(ws.doc).set("docsVersion", 1);
			docId = addDoc(ws.doc, { title: "Plan" }).id;
			applyMarkdownToFragment(pageFragment(ws.doc, docId), "# Plan\n\nFirst draft.\n", "api");
		}, "api");
		const result = await store.live.migrate(WS, {});
		expect(result).toMatchObject({ from: 1, to: 2, docs: [{ id: docId, action: "copy" }] });
		expect(existsSync(join(home, ".yard/docs/ydoc", `${docId}.ybin`))).toBe(true);
		const live = await client(store, liveRef(docId));
		expect(fragmentToMarkdown(ydocPage(live, docId))).toBe("# Plan\n\nFirst draft.\n");
		expect(ydocMeta(live).get("title")).toBe("Plan");
		// Layout v1: the doc's file, `docs/<prefix>-plan.md`.
		expect(ydocMeta(live).get("bundle")).toMatch(/^docs\/[a-z0-9]{8}-plan\.md$/);
		// Run again: nothing to copy.
		expect((await store.live.migrate(WS, {})).docs.map((d) => d.action)).toEqual(["keep"]);
	});

	test("typed in the live document reaches the workspace's page; an edit there (the file) reaches the live document", async () => {
		const live = await client(store, liveRef(docId));
		const before = Y.encodeStateVector(live);
		applyMarkdownToFragment(ydocPage(live, docId), "# Plan\n\nTyped live.\n", "user");
		await store.apply(liveRef(docId), b64(Y.encodeStateAsUpdate(live, before)));
		const ws = await store.open(wsRef);
		await until(() => fragmentToMarkdown(pageFragment(ws.doc, docId)).includes("Typed live."));
		// The mirrored change goes up for the workspace document's replica; the API's own edit is not echoed.
		expect(sent.some((s) => !s.ref.live)).toBe(true);

		sent.length = 0;
		applyMarkdownToFragment(pageFragment(ws.doc, docId), "# Plan\n\nTyped live.\n\nAdded in the file.\n", "file");
		await until(() => sent.some((s) => s.ref.live?.id === docId));
		const replica = await client(store, liveRef(docId));
		expect(fragmentToMarkdown(ydocPage(replica, docId))).toBe("# Plan\n\nTyped live.\n\nAdded in the file.\n");
		// What the runner sent for the live channel, applied to the first client, brings it to the same page.
		for (const s of sent.filter((s) => s.ref.live?.id === docId)) Y.applyUpdate(live, Buffer.from(s.update, "base64"));
		expect(fragmentToMarkdown(ydocPage(live, docId))).toBe(fragmentToMarkdown(ydocPage(replica, docId)));
	});

	test("an agent's mark is in the live document for everyone", async () => {
		await store.live.mark(liveRef(docId), "run_1", { agent: "Claude", section: null }, false);
		const replica = await client(store, liveRef(docId));
		expect(activeMarks(replica).map((m) => [m.key, m.mark.agent])).toEqual([["run_1", "Claude"]]);
		await store.live.mark(liveRef(docId), "run_1", { agent: "Claude", section: null }, true);
		expect(agentsMap(await client(store, liveRef(docId))).size).toBe(0);
	});

	test("a reload (a new runner) has what was typed", async () => {
		store.stop();
		const again = newStore();
		const replica = await client(again, liveRef(docId));
		expect(fragmentToMarkdown(ydocPage(replica, docId))).toBe("# Plan\n\nTyped live.\n\nAdded in the file.\n");
		expect((await again.state(liveRef(docId))).fresh).toBe(false);
	});

	test("a rollback puts the live page back into the workspace document and closes the live ones", async () => {
		const again = newStore();
		const result = await again.live.migrate(WS, { rollback: true });
		expect(result).toMatchObject({ from: 2, to: 1, docs: [{ id: docId, action: "restore" }] });
		const ws = await again.open(wsRef);
		expect(fragmentToMarkdown(pageFragment(ws.doc, docId))).toContain("Added in the file.");
		// Rolled back: opening the doc does not move the docs again on its own.
		await expect(again.state(liveRef(docId))).rejects.toMatchObject({ code: "not_migrated" });
		expect(existsSync(join(home, ".yard/docs/ydoc", `${docId}.ybin`))).toBe(true);
		// The next move does, and keeps what the live document had.
		expect(await again.live.migrate(WS, {})).toMatchObject({ from: 1, to: 2, docs: [{ id: docId, action: "keep" }] });
		const replica = await client(again, liveRef(docId));
		expect(fragmentToMarkdown(ydocPage(replica, docId))).toContain("Added in the file.");
		again.stop();
	});
});

describe("a doc opened before its workspace's docs were moved", () => {
	const WS2 = "ws_live000000000000000000001";
	const home2 = tempDir("yard-live-new-");
	const account2 = { workspaceId: WS2, home: home2, uid: 1000, gid: 1000 } as never;
	const store = new DocStore({ ...deps, dirFor: () => ({ account: account2, dir: home2 }) });
	stores.push(store);
	const ref = (id: string): DocRef => ({ workspaceId: WS2, container: null, sheet: null, live: { kind: "ydoc", id } });

	test("a new doc opens right away: the workspace's docs move to documents of their own on the way", async () => {
		const ws = await store.open({ workspaceId: WS2, container: null, sheet: null });
		let older = "";
		let made = "";
		ws.doc.transact(() => {
			settingsMap(ws.doc).set("docsVersion", 1);
			older = addDoc(ws.doc, { title: "Older" }).id;
			applyMarkdownToFragment(pageFragment(ws.doc, older), "# Older\n\nKept.\n", "api");
			made = addDoc(ws.doc, { title: "Untitled" }).id;
		}, "api");
		const replica = await client(store, ref(made));
		expect(ydocMeta(replica).get("title")).toBe("Untitled");
		expect(readSettingsVersion(ws.doc)).toBe(2);
		// The other doc moved too, its page copied.
		expect(existsSync(join(home2, ".yard/docs/ydoc", `${older}.ybin`))).toBe(true);
		expect(fragmentToMarkdown(ydocPage(await client(store, ref(older)), older))).toBe("# Older\n\nKept.\n");
	});

	test("a doc of a workspace whose tabs were never moved opens on its own, the version left for that move", async () => {
		const WS3 = "ws_live000000000000000000002";
		const home3 = tempDir("yard-live-tabs-");
		const own = new DocStore({ ...deps, dirFor: () => ({ account: { workspaceId: WS3, home: home3, uid: 1000, gid: 1000 } as never, dir: home3 }) });
		stores.push(own);
		const ws = await own.open({ workspaceId: WS3, container: null, sheet: null });
		const id = addDoc(ws.doc, { title: "Notes" }, "api").id;
		applyMarkdownToFragment(pageFragment(ws.doc, id), "# Notes\n", "api");
		const replica = await client(own, { workspaceId: WS3, container: null, sheet: null, live: { kind: "ydoc", id } });
		expect(fragmentToMarkdown(ydocPage(replica, id))).toBe("# Notes\n");
		expect(readSettingsVersion(ws.doc)).toBeUndefined();
	});
});

const readSettingsVersion = (doc: Y.Doc) => settingsMap(doc).get("docsVersion") as number | undefined;

describe("live canvases on the runner", () => {
	test("an extra canvas keeps its state and writes canvas.json in its bundle", async () => {
		const bundle = ".yard/canvas/sketch.ycanvas";
		const ref: DocRef = { ...wsRef, live: { kind: "ycanvas", id: bundle } };
		const store = newStore();
		await expect(store.state({ ...wsRef, live: { kind: "ycanvas", id: ".yard/canvas/missing.ycanvas" } })).rejects.toMatchObject({ code: "not_found" });
		mkdirSync(join(home, bundle), { recursive: true });
		const doc = await client(store, ref);
		addBlock(doc, { id: "n1", type: "note", title: "Idea", x: 0, y: 0 });
		await store.apply(ref, b64(Y.encodeStateAsUpdate(doc)));
		await until(() => existsSync(join(home, bundle, "canvas.json")));
		await until(() => JSON.parse(readFileSync(join(home, bundle, "canvas.json"), "utf8")).blocks.length === 1);
		store.stop();
		const reloaded = await client(newStore(), ref);
		expect(reloaded.getMap("blocks").has("n1")).toBe(true);
	});
});
