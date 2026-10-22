import { describe, expect, test } from "bun:test";
import { addBlock } from "@yard/shared/canvas";
import * as Y from "yjs";
import { contextOf, one } from "./context-testing.ts";

/** A board with two repository blocks: `atlas` pinned, `web` not. */
function board() {
	const doc = new Y.Doc();
	const atlas = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", pinned: true });
	const web = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/web", repoId: "rpo_2", slug: "web" });
	return { doc, atlas, web };
}

const repos = async (sheets: Map<string | null, Y.Doc>, options: Parameters<typeof contextOf>[1] = {}) => (await contextOf(sheets, options)).context.repos.sort();

describe("the repositories a context gives", () => {
	test("the pinned repository alone with nothing selected; a selected one joins it", async () => {
		const { doc, web } = board();
		expect(await repos(one(doc))).toEqual(["atlas"]);
		expect(await repos(one(doc), { picked: [web.id] })).toEqual(["atlas", "web"]);
	});

	test("a pin taken out of the request, an archived block and a hidden mirror give none", async () => {
		const { doc, atlas } = board();
		expect(await repos(one(doc), { excludedPins: [atlas.id] })).toEqual([]);
		addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/old", repoId: "rpo_3", slug: "old", pinned: true, archived: { at: "2026-10-05T10:00:00.000Z" } });
		const other = new Y.Doc();
		const cms = addBlock(other, { type: "repo", x: 0, y: 0, title: "northport/busfest-cms", repoId: "rpo_9", slug: "busfest-cms" });
		addBlock(doc, { type: "mirror", x: 0, y: 0, source: { doc: "sheet:ws_1:sht_devdevdevdevdevdevdevdevde", block: cms.id }, pinned: true, hidden: true });
		expect(await repos(new Map([[null, doc], ["sht_devdevdevdevdevdevdevdevde", other]]), { excludedPins: [atlas.id] })).toEqual([]);
	});

	test("a repository inside a pinned group, behind a mirror, or pinned on another tab is given", async () => {
		const doc = new Y.Doc();
		const group = addBlock(doc, { type: "context", x: 0, y: 0, title: "Product", pinned: true });
		addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", parent: group.id });
		const dev = new Y.Doc();
		const web = addBlock(dev, { type: "repo", x: 0, y: 0, title: "northport/web", repoId: "rpo_2", slug: "web" });
		addBlock(dev, { type: "repo", x: 0, y: 0, title: "northport/api", repoId: "rpo_4", slug: "api", pinned: true });
		addBlock(doc, { type: "mirror", x: 0, y: 0, source: { doc: "sheet:ws_1:sht_devdevdevdevdevdevdevdevde", block: web.id }, pinned: true });
		expect(await repos(new Map([[null, doc], ["sht_devdevdevdevdevdevdevdevde", dev]]), { elsewhere: true })).toEqual(["api", "atlas", "web"]);
	});

	test("a repository picked on another tab is carried into the request's context, once", async () => {
		const { doc } = board();
		const other = new Y.Doc();
		const theirs = addBlock(other, { type: "repo", x: 0, y: 0, title: "client/busfest-cms", repoId: "rpo_9", slug: "busfest-cms" });
		const twice = addBlock(other, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas" });
		const extra = [theirs.id, twice.id].map((id) => ({ kind: "block" as const, id, scope: { sheetId: "sht_1" } }));
		const { context } = await contextOf(new Map([[null, doc], ["sht_1", other]]), { extra, names: { sht_1: "Dev" } });
		expect(context.repos).toEqual(["atlas", "busfest-cms"]);
		expect(context.lines.find((l) => l.includes(theirs.id))).toContain("(on the tab “Dev”)");
	});

	test("a code excerpt gives its repository even when the repository block is not in the context", async () => {
		const { doc, web } = board();
		const code = addBlock(doc, { type: "code", x: 0, y: 0, repoBlockId: web.id, repoId: "rpo_2", path: "src/App.tsx", from: 4, to: 9 });
		const { context } = await contextOf(one(doc), { picked: [code.id] });
		expect(context.repos.sort()).toEqual(["atlas", "web"]);
		expect(context.lines.find((l) => l.includes(code.id))).toContain("repos/web/src/App.tsx lines 4-9");
		// One a project's agent made names its repository itself.
		const named = addBlock(doc, { type: "code", x: 0, y: 0, repoBlockId: "blk_gone", repoId: "rpo_7", repo: "tokens", path: "tokens.css" });
		expect(await repos(one(doc), { picked: [named.id] })).toEqual(["atlas", "tokens"]);
	});

	test("an account that reads the whole workspace is given every repository block", async () => {
		const { doc } = board();
		expect(await repos(one(doc), { everything: true })).toEqual(["atlas", "web"]);
	});

	test("a repository a project has no checkout of is said to be missing", async () => {
		const { doc, web } = board();
		const { context } = await contextOf(one(doc), { picked: [web.id], repoPath: (slug) => (slug === "atlas" ? "atlas" : null) });
		expect(context.lines.find((l) => l.includes(web.id))).toContain("not checked out in this task");
	});
});
