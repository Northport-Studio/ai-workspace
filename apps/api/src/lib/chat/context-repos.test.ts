import { describe, expect, test } from "bun:test";
import { addBlock, type Block } from "@yard/shared/canvas";
import * as Y from "yjs";
import { addContext, buildContext } from "./context.ts";

const at = (slug: string) => `repos/${slug}`;

/** A board with two repository blocks: `atlas` still flagged by an old canvas pin, `web` not. */
function board() {
	const doc = new Y.Doc();
	const atlas = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", pinned: true });
	const web = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/web", repoId: "rpo_2", slug: "web" });
	return { doc, atlas, web };
}

const repoBlock = (id: string, slug: string): Block => ({ id, type: "repo", x: 0, y: 0, w: 280, title: `northport/${slug}`, repoId: `rpo_${slug}`, slug, branch: "main", highlights: [] });

describe("the repositories a context gives", () => {
	test("none with nothing selected, an old pin included; a selected one is given", () => {
		const { doc, web } = board();
		expect(buildContext(doc, [], at).repos).toEqual([]);
		expect(buildContext(doc, [web.id], at).repos).toEqual(["web"]);
	});

	test("an archived block and a hidden mirror give none, even selected", () => {
		const doc = new Y.Doc();
		const old = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/old", repoId: "rpo_3", slug: "old", archived: { at: "2026-10-05T10:00:00.000Z" } });
		const mirror = addBlock(doc, { type: "mirror", x: 0, y: 0, source: { doc: "ws:ws_1", block: "blk_cms" }, hidden: true });
		const mirrors = new Map([[mirror.id, { block: repoBlock("blk_cms", "busfest-cms"), noteText: null, prefix: "", sheet: "Canvas", members: [] }]]);
		expect(buildContext(doc, [old.id, mirror.id], at, false, { mirrors }).repos).toEqual([]);
	});

	test("a repository inside a selected group, or behind a selected mirror, is given", () => {
		const doc = new Y.Doc();
		const group = addBlock(doc, { type: "context", x: 0, y: 0, title: "Product" });
		addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", parent: group.id });
		const mirror = addBlock(doc, { type: "mirror", x: 0, y: 0, source: { doc: "ws:ws_1", block: "blk_web" } });
		const mirrors = new Map([[mirror.id, { block: repoBlock("blk_web", "web"), noteText: null, prefix: "", sheet: "Canvas", members: [] }]]);
		expect(buildContext(doc, [group.id, mirror.id], at, false, { mirrors }).repos.sort()).toEqual(["atlas", "web"]);
	});

	test("a repository picked on another tab is carried into the request's context, once", () => {
		const { doc } = board();
		const other = new Y.Doc();
		const theirs = addBlock(other, { type: "repo", x: 0, y: 0, title: "client/busfest-cms", repoId: "rpo_9", slug: "busfest-cms" });
		const twice = addBlock(other, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas" });
		const into = buildContext(doc, [], at);
		addContext(into, buildContext(other, [theirs.id, twice.id], at, false, { prefix: "sheets/sht_1/", otherTab: "Dev" }), "sht_1");
		expect(into.repos).toEqual(["busfest-cms", "atlas"]);
	});

	test("a code excerpt gives its repository even when the repository block is not in the context", () => {
		const { doc, web } = board();
		const code = addBlock(doc, { type: "code", x: 0, y: 0, repoBlockId: web.id, repoId: "rpo_2", path: "src/App.tsx" });
		expect(buildContext(doc, [code.id], at).repos).toEqual(["web"]);
		// One a project's agent made names its repository itself.
		const named = addBlock(doc, { type: "code", x: 0, y: 0, repoBlockId: "blk_gone", repoId: "rpo_7", repo: "tokens", path: "tokens.css" });
		expect(buildContext(doc, [named.id], at).repos).toEqual(["tokens"]);
	});

	test("an account that reads the whole workspace is given every repository block", () => {
		const { doc } = board();
		expect(buildContext(doc, [], at, false, { all: true }).repos.sort()).toEqual(["atlas", "web"]);
	});
});
