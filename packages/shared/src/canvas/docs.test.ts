import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { applyMarkdownToFragment, fragmentToMarkdown, markdownToNode, nodeToMarkdown } from "../doc/markdown.ts";
import { addDoc, archiveDoc, archiveMovedDoc, autoNameDoc, deleteDoc, docFilePaths, docFilePrefix, docSlugs, fileBlocks, folderCounts, markdownReferenceIds, pageBlockIds, pageFragment, pageReferenceIds, placedIn, placeInDoc, readDocs, renameDoc, reorderDocs, suggestDocNames, uploadsOf } from "./docs.ts";
import { addBlock, getBlock } from "./ops.ts";

const board = () => {
	const doc = new Y.Doc();
	const a = addBlock(doc, { type: "note", title: "Pricing notes", x: 0, y: 0 });
	const b = addBlock(doc, { type: "file", title: "interviews.docx", file: "uploads/interviews.docx", x: 0, y: 0, filed: false, createdAt: "2026-10-01T10:00:00Z" });
	const c = addBlock(doc, { type: "image", title: "hero.png", file: "uploads/hero.png", x: 0, y: 0, filed: false, createdAt: "2026-10-02T10:00:00Z" });
	return { doc, a, b, c };
};

describe("docs", () => {
	test("add, rename, reorder and delete keep the side-nav order", () => {
		const { doc } = board();
		const one = addDoc(doc, { title: "Launch" });
		const two = addDoc(doc);
		expect(two.naming).toBe("untitled");
		expect(readDocs(doc).map((d) => d.id)).toEqual([one.id, two.id]);
		reorderDocs(doc, [two.id]);
		expect(readDocs(doc).map((d) => d.id)).toEqual([two.id, one.id]);
		expect(renameDoc(doc, two.id, "  Pricing ")!.title).toBe("Pricing");
		expect(deleteDoc(doc, one.id)).toBe(true);
		expect(readDocs(doc).map((d) => d.title)).toEqual(["Pricing"]);
		// The last doc goes too: a board may have none.
		expect(deleteDoc(doc, two.id)).toBe(true);
		expect(readDocs(doc)).toEqual([]);
	});

	test("an archived doc keeps its page and comes back where it was", () => {
		const { doc, a } = board();
		const one = addDoc(doc, { title: "Launch" });
		placeInDoc(doc, one.id, [a.id]);
		expect(archiveDoc(doc, one.id, true)!.archived).toBe(true);
		expect(pageBlockIds(pageFragment(doc, one.id))).toEqual([a.id]);
		expect(archiveDoc(doc, one.id, false)!.archived).toBeUndefined();
		expect(archiveDoc(doc, "doc_missing", true)).toBeNull();
		// Archived as moved (research moved to the org): it says where it went; brought back, it forgets.
		const target = addDoc(doc, { title: "Launch, again" });
		expect(archiveMovedDoc(doc, one.id, { id: target.id, projectId: "ws_library" })).toMatchObject({ archived: true, movedTo: { id: target.id, projectId: "ws_library" } });
		expect(archiveDoc(doc, one.id, false)).toMatchObject({ archived: undefined, movedTo: undefined });
	});

	test("an untitled doc takes its first suggestion once autoNameAt has passed, not before, and never over a name", () => {
		const { doc } = board();
		const d = addDoc(doc);
		const now = Date.parse("2026-10-13T10:00:00Z");
		const s = suggestDocNames(doc, d.id, ["Launch plan", "Launch plan", "Q4 launch", "Pricing", "Extra"], now)!;
		expect(s.naming).toBe("suggested");
		expect(s.suggestions).toEqual(["Launch plan", "Q4 launch", "Pricing"]);
		expect(autoNameDoc(doc, d.id, now + 60_000)).toBeNull();
		expect(autoNameDoc(doc, d.id, now + 5 * 60_000)!.title).toBe("Launch plan");
		expect(readDocs(doc)[0]!.naming).toBe("named");
		expect(suggestDocNames(doc, d.id, ["Other"], now)!.title).toBe("Launch plan");
	});

	test("placing one block makes an embed, several a Cards block, after a heading's section; placedIn finds them", () => {
		const { doc, a, b, c } = board();
		const d = addDoc(doc, { title: "Launch" });
		const page = pageFragment(doc, d.id);
		const h = (text: string) => {
			const el = new Y.XmlElement("heading");
			el.setAttribute("level", 2 as unknown as string);
			el.insert(0, [new Y.XmlText(text)]);
			return el;
		};
		page.insert(0, [h("Goal"), h("Research")]);
		expect(placeInDoc(doc, d.id, [a.id], { afterHeading: "Goal" })).toEqual([a.id]);
		expect(placeInDoc(doc, d.id, [b.id, c.id, "missing"])).toEqual([b.id, c.id]);
		expect(page.toArray().map((n) => (n as Y.XmlElement).nodeName)).toEqual(["heading", "reference", "heading", "cards"]);
		expect(pageBlockIds(page)).toEqual([a.id, b.id, c.id]);
		expect(placedIn(doc, c.id).map((m) => m.id)).toEqual([d.id]);
		// The markdown lists them as block references, the cards as a fence of them.
		const markdown = fragmentToMarkdown(page);
		expect(markdown).toContain(`[[block:${a.id}]](Pricing notes)`);
		expect(markdown).toContain("```cards\n");
		expect(markdown).toContain(`[[block:${b.id}]](interviews.docx)\n[[block:${c.id}]](hero.png)\n\`\`\``);
		expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
	});

	test("filing moves blocks out of Uploads into a folder without changing their ids", () => {
		const { doc, a, b, c } = board();
		expect(uploadsOf(doc).map((x) => x.id)).toEqual([c.id, b.id]);
		expect(fileBlocks(doc, [b.id, c.id], "Research/interviews")).toEqual([b.id, c.id]);
		expect(getBlock(doc, b.id)).toMatchObject({ id: b.id, folder: "Research/interviews", filed: true });
		expect(uploadsOf(doc)).toEqual([]);
		expect(fileBlocks(doc, [a.id], "../etc")).toEqual([]);
		expect(folderCounts([getBlock(doc, b.id)!, getBlock(doc, c.id)!])).toEqual([
			{ folder: "Research", count: 0 },
			{ folder: "Research/interviews", count: 2 },
		]);
		fileBlocks(doc, [b.id], null);
		expect(getBlock(doc, b.id)!.folder).toBeUndefined();
	});

	test("doc file names start with the doc's id, then the slug of its title", () => {
		const { doc } = board();
		const x = addDoc(doc, { title: "Launch plan" });
		const y = addDoc(doc, { title: "Launch  plan!" });
		const z = addDoc(doc);
		expect(docFilePrefix(x.id)).toBe(x.id.slice(4, 12));
		expect([...docSlugs(readDocs(doc)).entries()]).toEqual([
			[x.id, `${docFilePrefix(x.id)}-launch-plan`],
			[y.id, `${docFilePrefix(y.id)}-launch-plan`],
			[z.id, `${docFilePrefix(z.id)}-untitled`],
		]);
		// Ids that start alike still give each doc its own file.
		const twins = [
			{ ...readDocs(doc)[0]!, id: "doc_aaaaaaaa1111111111111111aa" },
			{ ...readDocs(doc)[0]!, id: "doc_aaaaaaaa2222222222222222aa" },
		];
		expect([...docSlugs(twins).values()]).toEqual(["aaaaaaaa-launch-plan", "aaaaaaaa-launch-plan-2"]);
	});
	test("a doc's file follows the layout: v1 by id and title, v2 a bundle that a rename does not move", () => {
		const doc = new Y.Doc();
		const a = addDoc(doc, { title: "Launch plan" });
		const b = addDoc(doc, { title: "Launch plan" });
		const metas = readDocs(doc);
		expect(docFilePaths(metas, 1).get(a.id)).toBe(`docs/${docFilePrefix(a.id)}-launch-plan.md`);
		expect([...docFilePaths(metas, 2).values()]).toEqual([".yard/docs/launch-plan.ydoc/index.md", ".yard/docs/launch-plan-2.ydoc/index.md"]);
		// `b` was made as "Untitled": its folder keeps that name.
		expect(docFilePaths(metas, 2, new Map([[b.id, ".yard/docs/untitled-2.ydoc"]])).get(b.id)).toBe(".yard/docs/untitled-2.ydoc/index.md");
	});
});

describe("cards markdown", () => {
	test("a cards fence with anything but block references stays a code block", () => {
		const text = "```cards\n[[block:blk_a]](A)\nhello\n```\n";
		expect(markdownToNode(text).firstChild!.type.name).toBe("codeBlock");
		expect(markdownToNode("```cards\n[[block:blk_a]](A)\n```\n").firstChild!.type.name).toBe("cards");
	});
});

describe("what a doc refers to", () => {
	test("placed blocks, mentioned blocks and named repositories, by their blocks, each once", () => {
		const { doc, a, b } = board();
		const repo = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rep_atlas", slug: "atlas" });
		const meta = addDoc(doc, { title: "Plan" });
		placeInDoc(doc, meta.id, [a.id]);
		applyMarkdownToFragment(pageFragment(doc, meta.id), `[[block:${a.id}]](Pricing notes)\n\nIn [[repo:atlas]](northport/atlas), see [[block:${b.id}]](the interviews) and [[repo:atlas]](atlas again), not [[repo:gone]](gone).\n`, "test");
		expect(pageBlockIds(pageFragment(doc, meta.id))).toEqual([a.id]);
		expect(pageReferenceIds(doc, meta.id)).toEqual([a.id, repo.id, b.id]);
		expect(markdownReferenceIds(doc, `[[repo:atlas]](x) [[block:${b.id}]](y) [[block:blk_missing]](z)`)).toEqual([repo.id, b.id]);
	});
});
