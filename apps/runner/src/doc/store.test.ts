import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, addDoc, docFilePrefix, fileBlocks, pageBlockIds, pageFragment, placeInDoc, readDocs, renameDoc, type Block, blocksMap, boxOf, getBlock, moveBlocks, noteFragmentName, noteHeightFor, readBlocks } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { tempDir } from "@yard/shared/testing";
import * as Y from "yjs";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";
import { until } from "../testing/stack.ts";

const WS = "ws_doc0000000000000000000000";
const ref = { workspaceId: WS, container: null };
const root = { workspaceId: WS, scope: "workspace" as const };
const author = { name: "Alex Kim", email: "alex@northport.dev" };

let t: TestRunner;
let home: string;
/** Stands in for the API's replica: applies what the runner emits, sends what it changes. */
let replica: Y.Doc;
const events: { name: string; payload: any }[] = [];

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	replica = new Y.Doc();
	t.runner.api = {
		call: (() => Promise.reject(new Error("no api"))) as never,
		emit: (name: string, payload: any) => {
			events.push({ name, payload });
			if (name === "doc.update") Y.applyUpdate(replica, Buffer.from(payload.update, "base64"), "runner");
		},
	} as never;
	const loaded = await t.call("doc.load", ref);
	expect(loaded.fresh).toBe(true);
	Y.applyUpdate(replica, Buffer.from(loaded.state, "base64"), "runner");
	replica.on("update", (update: Uint8Array, origin: unknown) => {
		if (origin !== "runner") void t.call("doc.apply", { ...ref, update: Buffer.from(update).toString("base64"), author });
	});
});
afterAll(() => t.stop());

/** A doc's file as the runner names it: its id's prefix, then the slug of its title. */
const docFile = (id: string, slug: string) => `docs/${docFilePrefix(id)}-${slug}.md`;

const lastDirty = () => events.filter((e) => e.name === "canvas.dirty").at(-1)?.payload;

const TOOL = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard-canvas.ts");
/** Runners of the tests that open a canvas of their own, stopped after each test. */
const started: TestRunner[] = [];
afterEach(async () => {
	for (const r of started.splice(0)) await r.stop();
});

/** A workspace of its own with its canvas open, and the agent's ways in: request files, notes in canvas/, and the box's `yard-canvas`. */
async function canvas(ws: string, container: string | null = null) {
	const ref = { workspaceId: ws, container };
	const t = createTestRunner();
	started.push(t);
	const home = (await t.call("workspace.provision", { workspaceId: ws, orgId: "org_x" })).home;
	const base = container ? join(home, container) : home;
	const dir = join(base, ".yard", "run", "canvas");
	mkdirSync(join(base, "canvas"), { recursive: true });
	mkdirSync(dir, { recursive: true });
	const entry = await t.runner.docs.open(ref);
	let n = 0;
	/** Writes a request (a string as it is), lets the runner look, and returns its answer. */
	const ask = async (body: unknown) => {
		const file = join(dir, `r${n++}`);
		writeFileSync(`${file}.json`, typeof body === "string" ? body : JSON.stringify(body));
		// A filed file moving under files/ writes the document again, which the next look waits for.
		for (let i = 0; i < 5 && !existsSync(`${file}.result.json`); i++) await t.runner.docs.rescan(ref);
		expect(existsSync(`${file}.json`)).toBe(false);
		return JSON.parse(readFileSync(`${file}.result.json`, "utf8"));
	};
	/** Runs the box's own `yard-canvas` in the workspace, as an agent does; the runner answers on its next look at the files. */
	const tool = async (...args: string[]) => {
		const proc = Bun.spawn(["bun", TOOL, ...args], { cwd: home, stdout: "pipe", stderr: "pipe" });
		const out = await new Response(proc.stdout).text();
		await proc.exited;
		return out
			.trim()
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));
	};
	const measure = (b: Block) => (b.type === "note" ? noteHeightFor(readFileSync(join(home, b.file ?? `canvas/${b.id}.md`), "utf8"), b.w) : undefined);
	const boxes = () => readBlocks(entry.doc).filter((b) => !b.parent && b.type !== "container").map((b) => ({ id: b.id, ...boxOf(b, measure) }));
	const byFile = (file: string) => readBlocks(entry.doc).find((b) => b.type === "note" && b.file === file)!;
	const note = (name: string, text: string) => writeFileSync(join(base, "canvas", `${name}.md`), text);
	return { t, ref, home, entry, ask, tool, boxes, byFile, note, rescan: () => t.runner.docs.rescan(ref) };
}

type Box = { id: string; x: number; y: number; w: number; h: number };
/** Pairs of boxes closer than `gap` (overlapping when gap is 0). */
const crowded = (boxes: Box[], gap = 0) => {
	const out: string[] = [];
	for (const [i, a] of boxes.entries())
		for (const b of boxes.slice(i + 1)) if (a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y) out.push(`${a.id}~${b.id}`);
	return out;
};

describe("canvas document on the runner", () => {
	test("edits become files: block metadata, note markdown, and a list of unsaved changes", async () => {
		const note = addBlock(replica, { type: "note", x: 40, y: 60, by: "Alex" });
		applyMarkdownToFragment(replica.getXmlFragment(noteFragmentName(note.id)), "# Bulk select\n\n- [ ] Shift-click selects a range\n", "user");
		addBlock(replica, { type: "link", x: 370, y: 300, title: "Support thread #4471", url: "https://support.northport.dev/t/4471" });

		await until(() => existsSync(join(home, "canvas", `${note.id}.md`)) && lastDirty()?.changes.length >= 2, 4000, "materialize");
		expect(readFileSync(join(home, "canvas", `${note.id}.md`), "utf8")).toBe("# Bulk select\n\n- [ ] Shift-click selects a range\n");
		const meta = JSON.parse(readFileSync(join(home, ".yard", "canvas", `${note.id}.json`), "utf8"));
		// The first line is the note's title in its metadata file…
		expect(meta).toMatchObject({ type: "note", x: 40, y: 60, by: "Alex", title: "Bulk select" });
		// …but the runner never writes it into the live block: that write could undo a move made at the same moment.
		await Bun.sleep(150);
		expect((getBlock(replica, note.id) as { title: string }).title).toBe("");
		expect(lastDirty().changes).toContain("Added Support thread #4471");
		expect(lastDirty().blocks).toBe(2);
	});

	test("Save commits with the editor as author and clears the unsaved list", async () => {
		const saved = await t.call("history.save", { ...ref, message: "First notes", author });
		expect(saved.sha).toMatch(/^[0-9a-f]{40}$/);
		expect(lastDirty().changes).toEqual([]);
		const log = await t.call("git.log", { root, limit: 1 });
		expect(log.commits[0]).toMatchObject({ message: "First notes", author: "Alex Kim" });
		// Document state and the offline snapshot are not part of history.
		const files = (await t.call("git.diffFiles", { root, target: saved.sha! })).files.map((f) => f.path);
		expect(files.some((f) => f.endsWith(".ybin") || f.endsWith("snapshot.json"))).toBe(false);
		expect(files.filter((f) => f.startsWith(".yard/canvas/")).length).toBe(2);
		expect((await t.call("history.status", ref)).dirty).toEqual([]);
	});

	test("moving blocks is reported once, not per drag", async () => {
		const [a, b] = readBlocks(replica);
		moveBlocks(replica, [{ id: a!.id, x: 100, y: 100 }]);
		await until(() => lastDirty()?.changes.includes("Moved 1 block"), 4000);
		moveBlocks(replica, [{ id: a!.id, x: 120, y: 120 }, { id: b!.id, x: 400, y: 320 }]);
		await until(() => lastDirty()?.changes.includes("Moved 2 blocks"), 4000);
		expect(lastDirty().changes.filter((c: string) => c.startsWith("Moved"))).toEqual(["Moved 2 blocks"]);
	});

	test("a file edited on disk flows into the live document", async () => {
		const note = readBlocks(replica).find((b) => b.type === "note")!;
		writeFileSync(join(home, "canvas", `${note.id}.md`), "# Bulk select\n\n- [x] Shift-click selects a range\n- [ ] Delete with Undo\n");
		await until(() => fragmentToMarkdown(replica.getXmlFragment(noteFragmentName(note.id))).includes("Delete with Undo"), 4000, "file → doc");
		expect(fragmentToMarkdown(replica.getXmlFragment(noteFragmentName(note.id)))).toContain("- [x] Shift-click");
	});

	test("a markdown file dropped into canvas/ becomes a note, and deleting a note's file removes the block", async () => {
		writeFileSync(join(home, "canvas", "summary.md"), "# Summary\n\nWritten by an agent.\n");
		await until(() => readBlocks(replica).some((b) => b.type === "note" && b.file === "canvas/summary.md"), 4000, "new note");
		const created = readBlocks(replica).find((b) => b.type === "note" && b.file === "canvas/summary.md")!;
		expect(fragmentToMarkdown(replica.getXmlFragment(noteFragmentName(created.id)))).toContain("Written by an agent.");
		await until(() => existsSync(join(home, ".yard", "canvas", `${created.id}.json`)), 4000);

		rmSync(join(home, "canvas", "summary.md"));
		await until(() => !readBlocks(replica).some((b) => b.id === created.id), 4000, "note removed");
	});

	test("restore puts the canvas back as a new commit and every replica follows", async () => {
		const first = (await t.call("git.log", { root })).commits.find((c) => c.message === "First notes")!;
		const before = readBlocks(replica).length;
		addBlock(replica, { type: "link", x: 0, y: 0, title: "Temporary", url: "https://example.com" });
		await until(() => lastDirty()?.changes.includes("Added Temporary"), 4000);

		const restored = await t.call("history.restore", { ...ref, sha: first.sha, author });
		expect(restored.sha).not.toBe(first.sha);
		await until(() => !readBlocks(replica).some((b) => b.type === "link" && b.title === "Temporary"), 4000, "restore");
		expect(readBlocks(replica).length).toBe(before);
		const note = readBlocks(replica).find((b) => b.type === "note")!;
		expect(note).toMatchObject({ x: 40, y: 60 });
		expect(fragmentToMarkdown(replica.getXmlFragment(noteFragmentName(note.id)))).toBe("# Bulk select\n\n- [ ] Shift-click selects a range\n");
		const log = await t.call("git.log", { root, limit: 2 });
		expect(log.commits[0]!.message).toStartWith("Revert to");
	});

	test("a doc is docs/<slug>.md with its embeds as block references, and editing the file changes the doc", async () => {
		const note = readBlocks(replica).find((b) => b.type === "note")!;
		const meta = addDoc(replica, { title: "Launch plan" });
		placeInDoc(replica, meta.id, [note.id]);
		const file = join(home, docFile(meta.id, "launch-plan"));
		await until(() => existsSync(file), 4000, "doc file");
		expect(readFileSync(file, "utf8")).toBe(`# Launch plan\n\n[[block:${note.id}]](Bulk select)\n`);
		expect(JSON.parse(readFileSync(join(home, ".yard", "docs.json"), "utf8"))).toMatchObject([{ id: meta.id, title: "Launch plan", file: docFile(meta.id, "launch-plan") }]);
		writeFileSync(file, `# Launch\n\nWhat ships first.\n\n[[block:${note.id}]](Bulk select)\n`);
		await until(() => readDocs(replica)[0]?.title === "Launch" && fragmentToMarkdown(pageFragment(replica, meta.id)).includes("What ships first."), 4000, "file → doc");
		// The new title is a new file name; the old file goes.
		await until(() => existsSync(join(home, docFile(meta.id, "launch"))) && !existsSync(file), 4000, "renamed file");
		expect(pageBlockIds(pageFragment(replica, meta.id))).toEqual([note.id]);
	});

	test("a write-up to a doc's file just before it is renamed is not lost", async () => {
		const meta = addDoc(replica);
		const old = join(home, docFile(meta.id, "untitled"));
		await until(() => existsSync(old), 4000, "doc file");
		// The agent writes the path it was given, and the doc is renamed before the runner has read the file.
		writeFileSync(old, "# Untitled\n\n## Findings\n\nWhat the agent found.\n");
		renameDoc(replica, meta.id, "Hacker News investigation");
		const renamed = join(home, docFile(meta.id, "hacker-news-investigation"));
		await until(() => existsSync(renamed) && readFileSync(renamed, "utf8").includes("What the agent found."), 4000, "write-up in the renamed file");
		expect(readFileSync(renamed, "utf8")).toBe("# Hacker News investigation\n\n## Findings\n\nWhat the agent found.\n");
		expect(fragmentToMarkdown(pageFragment(replica, meta.id))).toContain("What the agent found.");
		await until(() => !existsSync(old), 4000, "old file gone");
	});

	test("a write-up to a doc's old path after a rename goes into the doc, and the user's edit meanwhile stays", async () => {
		const meta = addDoc(replica, { title: "Draft" });
		const old = join(home, docFile(meta.id, "draft"));
		await until(() => existsSync(old), 4000, "doc file");
		renameDoc(replica, meta.id, "Release notes");
		const renamed = join(home, docFile(meta.id, "release-notes"));
		await until(() => existsSync(renamed) && !existsSync(old), 4000, "renamed file");
		const index = JSON.parse(readFileSync(join(home, ".yard", "docs.json"), "utf8")) as { id: string; file: string; formerFiles?: string[] }[];
		expect(index.find((e) => e.id === meta.id)).toMatchObject({ file: docFile(meta.id, "release-notes"), formerFiles: [docFile(meta.id, "draft")] });
		// The user types at the top while the agent, still holding the old path, writes its part below.
		applyMarkdownToFragment(pageFragment(replica, meta.id), "Intro by the user.\n", "user");
		await until(() => readFileSync(renamed, "utf8").includes("Intro by the user."), 4000, "user's edit written");
		writeFileSync(old, "# Draft\n\n## Changes\n\nWhat the agent wrote.\n");
		await until(() => fragmentToMarkdown(pageFragment(replica, meta.id)).includes("What the agent wrote."), 4000, "old path → doc");
		// The old heading does not rename the doc back, and the old file goes.
		expect(readDocs(replica).find((d) => d.id === meta.id)?.title).toBe("Release notes");
		await until(() => !existsSync(old) && readFileSync(renamed, "utf8").includes("What the agent wrote."), 4000, "old file folded in");
		expect(readFileSync(renamed, "utf8")).toContain("Intro by the user.");
	});

	test("a file of docs/ that starts with a doc's id prefix goes into that doc, and a new Untitled doc gets a name of its own", async () => {
		const meta = addDoc(replica);
		await until(() => existsSync(join(home, docFile(meta.id, "untitled"))), 4000, "doc file");
		renameDoc(replica, meta.id, "Summary");
		await until(() => existsSync(join(home, docFile(meta.id, "summary"))), 4000, "renamed file");
		// Another doc made right away is Untitled too, but its file is not the one the first doc had.
		const next = addDoc(replica);
		await until(() => existsSync(join(home, docFile(next.id, "untitled"))), 4000, "second doc file");
		expect(docFile(next.id, "untitled")).not.toBe(docFile(meta.id, "untitled"));
		// An agent writes under a name of its own that starts with the first doc's prefix.
		const stray = join(home, "docs", `${docFilePrefix(meta.id)}-summary-draft.md`);
		writeFileSync(stray, "# Summary draft\n\nWritten under another name.\n");
		await until(() => fragmentToMarkdown(pageFragment(replica, meta.id)).includes("Written under another name."), 4000, "prefix → doc");
		await until(() => !existsSync(stray), 4000, "stray file gone");
		expect(fragmentToMarkdown(pageFragment(replica, next.id))).not.toContain("Written under another name.");
		expect(readDocs(replica).find((d) => d.id === meta.id)?.title).toBe("Summary");
	});

	test("filing an upload into a folder moves its file there and keeps its id", async () => {
		writeFileSync(join(home, "uploads-test.png"), "png");
		const image = addBlock(replica, { type: "image", title: "hero.png", file: "uploads-test.png", x: 0, y: 0, filed: false });
		fileBlocks(replica, [image.id], "Research/heroes");
		await until(() => (getBlock(replica, image.id) as { file: string }).file === "files/Research/heroes/uploads-test.png", 4000, "moved file");
		expect(readFileSync(join(home, "files", "Research", "heroes", "uploads-test.png"), "utf8")).toBe("png");
		expect(existsSync(join(home, "uploads-test.png"))).toBe(false);
	});

	test("after a restart the document comes back from its saved state, not as new content", async () => {
		const stateBefore = (await t.call("doc.load", ref)).state;
		await t.runner.docs.closeWorkspace(WS);
		const reloaded = await t.call("doc.load", ref);
		expect(reloaded.fresh).toBe(false);
		const merged = new Y.Doc();
		Y.applyUpdate(merged, Buffer.from(stateBefore, "base64"));
		Y.applyUpdate(merged, Buffer.from(reloaded.state, "base64"));
		const note = readBlocks(merged).find((b) => b.type === "note")!;
		// Merging old and reloaded state must not duplicate text.
		expect(fragmentToMarkdown(merged.getXmlFragment(noteFragmentName(note.id)))).toBe("# Bulk select\n\n- [ ] Shift-click selects a range\n");
	});
});

describe("yard-canvas requests", () => {
	test("an extract request becomes a code block beside its repo block; bad requests are refused", async () => {
		const c = await canvas("ws_canvasreq00000000000000000");
		const repo = addBlock(c.entry.doc, { type: "repo", x: 0, y: 0, title: "acme/app", repoId: "rpo_1", slug: "app" }, "api");
		mkdirSync(join(c.home, "repos", "app", "docs"), { recursive: true });
		writeFileSync(join(c.home, "repos", "app", "docs", "roadmap.md"), "# Roadmap\n");
		const outside = tempDir("yard-outside-");
		writeFileSync(join(outside, "secret.md"), "TOP SECRET");
		symlinkSync(join(outside, "secret.md"), join(c.home, "repos", "app", "link.md"));
		const codes = () => readBlocks(c.entry.doc).filter((b) => b.type === "code");

		const first = await c.ask({ op: "extract", repo: "app", path: "docs/roadmap.md" });
		expect(first).toMatchObject({ ok: true, existing: false });
		const block = codes()[0]!;
		expect(block).toMatchObject({ id: first.blockId, repoBlockId: repo.id, repoId: "rpo_1", path: "docs/roadmap.md", by: "Agent" });
		expect(block.x).toBeGreaterThanOrEqual(repo.x + repo.w);

		expect(await c.ask({ op: "extract", repo: "app", path: "docs/roadmap.md" })).toMatchObject({ ok: true, blockId: first.blockId, existing: true, x: block.x, y: block.y });
		expect(await c.ask({ op: "extract", repo: "app", path: "docs/roadmap.md", from: 1, to: 1 })).toMatchObject({ ok: true, existing: false });
		expect(codes()).toHaveLength(2);

		expect((await c.ask({ op: "extract", repo: "app", path: "../../etc/passwd" })).ok).toBe(false);
		expect((await c.ask({ op: "extract", repo: "..", path: "etc/passwd" })).ok).toBe(false);
		expect((await c.ask({ op: "extract", repo: "app", path: "link.md" })).ok).toBe(false);
		expect((await c.ask({ op: "extract", repo: "other", path: "docs/roadmap.md" })).error).toContain("no repository block");
		expect((await c.ask({ op: "extract", repo: "app", path: "docs/missing.md" })).error).toContain("not a file");
		expect((await c.ask("{ not json")).ok).toBe(false);
		expect(codes()).toHaveLength(2);
	});

	test("in a project, an extract names its repository (a checkout in the project directory) and needs no repo block", async () => {
		const c = await canvas("ws_canvasreqproj00000000000000", "proj");
		const project = join(c.home, "proj");
		mkdirSync(join(project, "app", "src"), { recursive: true });
		writeFileSync(join(project, "spec.md"), "# Proj\n");
		writeFileSync(join(project, "app", ".git"), "gitdir: /elsewhere\n");
		writeFileSync(join(project, "app", "src", "tokens.ts"), "export const a = 1;\n");
		mkdirSync(join(project, "notes"), { recursive: true });
		writeFileSync(join(project, "notes", "a.md"), "# A\n");
		const codes = () => readBlocks(c.entry.doc).filter((b) => b.type === "code");

		const first = await c.ask({ op: "extract", repo: "app", path: "src/tokens.ts" });
		expect(first).toMatchObject({ ok: true, existing: false });
		expect(codes()[0]).toMatchObject({ id: first.blockId, repoBlockId: "", repo: "app", path: "src/tokens.ts", by: "Agent" });
		expect(await c.ask({ op: "extract", repo: "app", path: "src/tokens.ts" })).toMatchObject({ ok: true, blockId: first.blockId, existing: true });
		// Not a checkout (no .git), traversal, a missing file.
		expect((await c.ask({ op: "extract", repo: "notes", path: "a.md" })).error).toContain("no repository");
		expect((await c.ask({ op: "extract", repo: "app", path: "../spec.md" })).ok).toBe(false);
		expect((await c.ask({ op: "extract", repo: "app", path: "src/missing.ts" })).error).toContain("not a file");
		expect(codes()).toHaveLength(1);
	});

	test("an agent's note opens sized for its text; size changes blocks named by id or file", async () => {
		const c = await canvas("ws_canvaslayout000000000000000");
		c.note("short", "# Short\n\nOne line.\n");
		c.note("design", ["# Design system", "", "![Tokens](uploads/tokens.png)", "", ...Array.from({ length: 40 }, (_, i) => `- \`apps/app/src/lib/design/file-${i}.ts\`: what lives in this file and why it matters to the design`)].join("\n"));
		await c.rescan();
		const short = c.byFile("canvas/short.md");
		const design = c.byFile("canvas/design.md");
		expect(short.w).toBe(280);
		expect(short.h).toBeUndefined();
		expect(design.w).toBeGreaterThanOrEqual(480);
		expect(design.h).toBe(560);
		// Placed apart, by the heights their text suggests.
		const apart = short.x >= design.x + design.w || design.x >= short.x + short.w || short.y >= design.y + 560 || design.y >= short.y + 120;
		expect(apart).toBe(true);

		expect(await c.ask({ op: "size", target: "canvas/short.md", w: 400 })).toMatchObject({ ok: true, blockId: short.id, w: 400 });
		expect(c.byFile("canvas/short.md")).toMatchObject({ w: 400 });
		expect((await c.ask({ op: "size", target: short.id, w: 99999 })).ok).toBe(false);
		expect((await c.ask({ op: "size", target: "canvas/none.md", w: 300 })).error).toContain("nothing on this canvas");

		// The other canvas tools went: a group, a connector, a layout and a tree are not requests any more.
		for (const body of [{ op: "group", title: "Design", targets: [short.id] }, { op: "connect", from: short.id, to: design.id }, { op: "layout", layout: "grid" }, { op: "tree", source: "outline.md" }]) {
			expect(await c.ask(body)).toEqual({ ok: false, error: "not a valid request" });
		}
	});
});

describe("agent layout keeps blocks apart", () => {
	const positions = (boxes: Box[], except: string[]) => boxes.filter((b) => !except.includes(b.id)).map(({ id, x, y }) => ({ id, x, y }));

	test("size: a note widened over its neighbour moves clear of it; the neighbour stays", async () => {
		const c = await canvas("ws_layoutsize0000000000000000");
		c.note("a", "# A\n\nShort.\n");
		c.note("b", "# B\n\nShort too.\n");
		await c.rescan();
		const a = c.byFile("canvas/a.md");
		const b = c.byFile("canvas/b.md");
		// B right beside A, as an agent's notes often end up.
		moveBlocks(c.entry.doc, [{ id: b.id, x: a.x + a.w + 40, y: a.y }]);
		const before = positions(c.boxes(), [a.id]);
		const result = await c.ask({ op: "size", target: "canvas/a.md", w: 520 });
		expect(result).toMatchObject({ ok: true, blockId: a.id, w: 520, relocated: true });
		const moved = c.byFile("canvas/a.md");
		expect({ x: moved.x, y: moved.y }).toEqual({ x: result.x, y: result.y });
		expect(crowded(c.boxes(), 20)).toEqual([]);
		expect(positions(c.boxes(), [a.id])).toEqual(before);
		// Room enough: it stays where it is and says nothing about moving.
		const again = await c.ask({ op: "size", target: "canvas/a.md", w: 480 });
		expect(again).toMatchObject({ ok: true, x: result.x, y: result.y, w: 480 });
		expect(again.relocated).toBeUndefined();
	});

	test("a note an agent extends grows clear of the block below it", async () => {
		const c = await canvas("ws_layoutgrow0000000000000000");
		c.note("top", "# Top\n\nOne line.\n");
		c.note("below", "# Below\n\nAnother.\n");
		await c.rescan();
		const top = c.byFile("canvas/top.md");
		const below = c.byFile("canvas/below.md");
		moveBlocks(c.entry.doc, [{ id: below.id, x: top.x, y: top.y + 160 }]);
		await c.rescan();
		c.note("top", ["# Top", "", ...Array.from({ length: 20 }, (_, i) => `Line ${i} of a note that keeps growing as the agent writes.`)].join("\n"));
		await c.rescan();
		expect(crowded(c.boxes())).toEqual([]);
		expect(c.byFile("canvas/below.md")).toMatchObject({ x: top.x, y: top.y + 160 });
	});

	test("the screenshot's scenario: notes, widened, leave nothing overlapping", async () => {
		const c = await canvas("ws_layoutscenario000000000000");
		const firsts: string[] = [];
		for (const topic of ["Workspace UX", "Canvas", "Runner", "Agents"]) {
			for (let i = 0; i < 3; i++) {
				const name = `${topic.toLowerCase().replace(/\s+/g, "-")}-${i}`;
				c.note(name, [`# ${topic} ${i}`, "", ...Array.from({ length: 3 + i * 2 }, (_, k) => `- Finding ${k} about ${topic.toLowerCase()} and what it means for the workspace.`)].join("\n"));
				if (i === 0) firsts.push(`canvas/${name}.md`);
			}
		}
		await c.rescan();
		for (const target of firsts) expect((await c.ask({ op: "size", target, w: 520 })).ok).toBe(true);
		expect(crowded(c.boxes())).toEqual([]);
	});

	test("ten notes an agent writes in a row never overlap", async () => {
		const c = await canvas("ws_layoutten00000000000000000");
		for (let i = 0; i < 10; i++) {
			c.note(`free-${i}`, [`# Free ${i}`, "", ...Array.from({ length: i % 4 }, (_, k) => `- Point ${k} of a note an agent wrote.`)].join("\n"));
			await c.rescan();
		}
		expect(c.boxes()).toHaveLength(10);
		expect(crowded(c.boxes())).toEqual([]);
	});

	test("move puts a block at a place, or next to it when that is taken", async () => {
		const c = await canvas("ws_layoutmove0000000000000000");
		c.note("a", "# A\n\nOne.\n");
		c.note("b", "# B\n\nTwo.\n");
		await c.rescan();
		const a = c.byFile("canvas/a.md");
		const b = c.byFile("canvas/b.md");
		expect(await c.ask({ op: "move", target: "canvas/a.md", x: 2000, y: 1200 })).toMatchObject({ ok: true, blockId: a.id, x: 2000, y: 1200 });
		expect(await c.ask({ op: "move", target: b.id, x: 2010, y: 1210 })).toMatchObject({ ok: true, relocated: true });
		expect(crowded(c.boxes())).toEqual([]);
		expect((await c.ask({ op: "move", target: "canvas/none.md", x: 0, y: 0 })).ok).toBe(false);
	});
});

describe("yard-canvas tool", () => {
	test("yard-canvas monitor puts a flow, cron monitor, insight board or environment on the canvas once; malformed ids are refused", async () => {
		const c = await canvas("ws_monitorblock00000000000000");
		const [flow] = await c.tool("monitor", "flw_abc123", "--title", "Checkout");
		expect(flow).toMatchObject({ ok: true, existing: false });
		expect(getBlock(c.entry.doc, flow.blockId)).toMatchObject({ type: "flow", monitorId: "flw_abc123", title: "Checkout", by: "Agent", w: 460 });
		const env = await c.ask({ op: "monitor", id: "menv_staging01" });
		expect(env).toMatchObject({ ok: true, existing: false });
		expect(getBlock(c.entry.doc, env.blockId)).toMatchObject({ type: "environment", environmentId: "menv_staging01", title: "" });
		expect(getBlock(c.entry.doc, (await c.ask({ op: "monitor", id: "cmon_nightly1" })).blockId)).toMatchObject({ type: "cron", monitorId: "cmon_nightly1" });
		expect(getBlock(c.entry.doc, (await c.ask({ op: "monitor", id: "ibrd_board01" })).blockId)).toMatchObject({ type: "insight", monitorId: "ibrd_board01" });
		expect(crowded(c.boxes())).toEqual([]);

		// Asked again for the same id: the block already there.
		const block = getBlock(c.entry.doc, flow.blockId)!;
		expect(await c.ask({ op: "monitor", id: "flw_abc123" })).toMatchObject({ ok: true, existing: true, blockId: flow.blockId, x: block.x, y: block.y });
		expect(readBlocks(c.entry.doc).filter((b) => b.type === "flow")).toHaveLength(1);

		const before = readBlocks(c.entry.doc).length;
		for (const id of ["flw_../x", "abc_123456", "flw_ABC123", "flw_12", "menv_", "../../flw_abc123"]) expect((await c.ask({ op: "monitor", id })).ok).toBe(false);
		expect((await c.ask({ op: "monitor", id: "flw_abc123", title: "" })).ok).toBe(false);
		expect((await c.tool("monitor", "flw_../x"))[0]).toMatchObject({ ok: false, error: expect.stringContaining("not a monitor id") });
		expect(readBlocks(c.entry.doc)).toHaveLength(before);
	}, 30_000);

	test("yard-canvas goal puts a goal on the canvas once; malformed ids are refused", async () => {
		const c = await canvas("ws_goalblock0000000000000000");
		const [made] = await c.tool("goal", "gol_abc123def", "--title", "Build my own Discord");
		expect(made).toMatchObject({ ok: true, existing: false });
		expect(getBlock(c.entry.doc, made.blockId)).toMatchObject({ type: "goal", goalId: "gol_abc123def", title: "Build my own Discord", by: "Agent", w: 400 });
		const block = getBlock(c.entry.doc, made.blockId)!;
		expect(await c.ask({ op: "goal", id: "gol_abc123def" })).toMatchObject({ ok: true, existing: true, blockId: made.blockId, x: block.x, y: block.y });
		expect(readBlocks(c.entry.doc).filter((b) => b.type === "goal")).toHaveLength(1);

		const before = readBlocks(c.entry.doc).length;
		for (const id of ["gol_../x", "flw_abc123", "gol_ABC123", "gol_12", "gol_", "../../gol_abc123"]) expect((await c.ask({ op: "goal", id })).ok).toBe(false);
		expect((await c.ask({ op: "goal", id: "gol_abc123def", title: "" })).ok).toBe(false);
		expect((await c.tool("goal", "gol_../x"))[0]).toMatchObject({ ok: false, error: expect.stringContaining("not a goal id") });
		expect(readBlocks(c.entry.doc)).toHaveLength(before);
	}, 30_000);

	test("the box's yard-canvas runs move and list against the runner", async () => {
		const c = await canvas("ws_layouttool0000000000000000");
		c.note("one", "# One\n\nFirst.\n");
		c.note("two", "# Two\n\nSecond.\n");
		await c.rescan();
		const [moved] = await c.tool("move", "canvas/one.md", "-300", "40");
		expect(moved).toMatchObject({ ok: true, x: -300, y: 40 });
		c.t.runner.docs.materialize(c.entry);
		const listed = await c.tool("list");
		expect(listed.filter((l) => l.type === "note")).toHaveLength(2);
	}, 30_000);
});

describe("yard-canvas on a document that keeps docs", () => {
	test("before the document has docs, the canvas requests work and file/place are refused; after, the other way round", async () => {
		const c = await canvas("ws_docsrefuse000000000000000");
		const note = addBlock(c.entry.doc, { type: "note", x: 0, y: 0, title: "One" }, "api");
		expect(await c.ask({ op: "move", target: note.id, x: 400, y: 40 })).toMatchObject({ ok: true });
		expect(await c.ask({ op: "file", target: note.id, folder: "Research" })).toMatchObject({ ok: false });
		addDoc(c.entry.doc, { title: "Editors compared" });
		for (const req of [{ op: "size", target: note.id, w: 400 }, { op: "move", target: note.id, x: 0, y: 0 }]) {
			expect(await c.ask(req)).toEqual({ ok: false, error: "the docs have no canvas: use file/place" });
		}
		// What does not lay out a canvas still works.
		expect(await c.ask({ op: "monitor", id: "flw_abcdef123" })).toMatchObject({ ok: true });
	});

	test("file makes a block of a file the agent wrote and files it; place shows it in a doc after a heading; docs lists both", async () => {
		const c = await canvas("ws_docsfile00000000000000000");
		const meta = addDoc(c.entry.doc, { title: "Editors compared" });
		applyMarkdownToFragment(pageFragment(c.entry.doc, meta.id), "## Options\n\nThree.\n\n## Decision\n\nPick one.\n", "api");
		mkdirSync(join(c.home, "research"), { recursive: true });
		writeFileSync(join(c.home, "research", "editors.md"), "# Editors\n\nTiptap, Lexical, Slate.\n");
		mkdirSync(join(c.home, "uploads"), { recursive: true });
		writeFileSync(join(c.home, "uploads", "chart.png"), "png");

		const filed = await c.ask({ op: "file", target: "research/editors.md", folder: "Research/editors-compared" });
		expect(filed).toMatchObject({ ok: true, folder: "Research/editors-compared" });
		expect(getBlock(c.entry.doc, filed.blockId)).toMatchObject({ type: "file", file: expect.stringContaining("editors.md"), folder: "Research/editors-compared", filed: true, by: "Agent", cameFrom: { via: "agent" } });
		const picture = await c.ask({ op: "file", target: "uploads/chart.png", folder: "Research/editors-compared" });
		expect(getBlock(c.entry.doc, picture.blockId)).toMatchObject({ type: "image", folder: "Research/editors-compared" });
		// Asked again for the same file: the same block, not a second one.
		const again = await c.ask({ op: "file", target: filed.blockId, folder: "Research" });
		expect(again).toMatchObject({ ok: true, blockId: filed.blockId, folder: "Research" });
		expect(await c.ask({ op: "file", target: "research/missing.md", folder: "Research" })).toMatchObject({ ok: false });
		expect(await c.ask({ op: "file", target: filed.blockId, folder: "../etc" })).toMatchObject({ ok: false, error: "not a valid request" });

		const placed = await c.ask({ op: "place", target: picture.blockId, doc: "editors compared", after: "Options" });
		expect(placed).toEqual({ ok: true, blockId: picture.blockId, docId: meta.id });
		expect(pageBlockIds(pageFragment(c.entry.doc, meta.id))).toEqual([picture.blockId]);
		const md = fragmentToMarkdown(pageFragment(c.entry.doc, meta.id));
		expect(md.indexOf(`[[block:${picture.blockId}]]`)).toBeLessThan(md.indexOf("## Decision"));
		expect(await c.ask({ op: "place", target: picture.blockId, doc: "No such doc" })).toMatchObject({ ok: false, error: expect.stringContaining("Editors compared") });

		const listed = await c.ask({ op: "docs" });
		expect(listed.docs).toEqual([{ id: meta.id, title: "Editors compared", file: docFile(meta.id, "editors-compared") }]);
		expect(listed.folders).toEqual(expect.arrayContaining([{ folder: "Research", count: 1 }, { folder: "Research/editors-compared", count: 1 }]));
	});

	test("the box's yard-canvas files, places and lists against the runner, and refuses move in a document with docs", async () => {
		const c = await canvas("ws_docstool00000000000000000");
		const meta = addDoc(c.entry.doc, { title: "Notes" });
		mkdirSync(join(c.home, "research"), { recursive: true });
		writeFileSync(join(c.home, "research", "plan.md"), "# Plan\n");
		const [filed] = await c.tool("file", "research/plan.md", "--folder", "Research/plans");
		expect(filed).toMatchObject({ ok: true, folder: "Research/plans" });
		expect((await c.tool("place", filed.blockId, "--doc", meta.id))[0]).toMatchObject({ ok: true, docId: meta.id });
		expect((await c.tool("docs"))[0].docs).toEqual([{ id: meta.id, title: "Notes", file: docFile(meta.id, "notes") }]);
		expect(await c.tool("move", filed.blockId, "10", "10")).toEqual([{ ok: false, error: "the docs have no canvas: use file/place" }]);
		expect((await c.tool("file", "research/plan.md", "--folder", "../up"))[0]).toMatchObject({ ok: false, error: expect.stringContaining("not a folder name") });
	}, 30_000);
});

describe("hostile paths", () => {
	test("a note cannot be pointed outside its canvas, and planted symlinks are never read or written through", async () => {
		const outside = tempDir("yard-outside-");
		writeFileSync(join(outside, "secret.txt"), "TOP SECRET");
		const c = await canvas("ws_hostile0000000000000000000");
		const { t, home, entry } = c;
		const root = { workspaceId: c.ref.workspaceId, scope: "workspace" as const };

		// 1. A block written by a browser with a traversal path: the path is dropped, the note lands in canvas/.
		entry.doc.transact(() => blocksMap(entry.doc).set("blk_evil", { id: "blk_evil", type: "note", x: 0, y: 0, w: 280, title: "", file: "../../../outside.md" } as never), "api");
		applyMarkdownToFragment(entry.doc.getXmlFragment(noteFragmentName("blk_evil")), "# pwned\n", "api");
		// 2. A block whose id is a path.
		entry.doc.transact(() => blocksMap(entry.doc).set("../../x", { id: "../../x", type: "link", x: 0, y: 0, w: 240, title: "x", url: "https://example.com" } as never), "api");
		t.runner.docs.materialize(entry);
		expect(existsSync(join(home, "canvas", "blk_evil.md"))).toBe(true);
		expect(existsSync(join(home, "..", "outside.md"))).toBe(false);
		expect(existsSync(join(home, "..", "..", "outside.md"))).toBe(false);
		expect(existsSync(join(home, "x.json"))).toBe(false);

		// 3. Symlinks planted from inside the box: a note file, the snapshot, and a metadata file.
		symlinkSync(join(outside, "secret.txt"), join(home, "canvas", "linked.md"));
		rmSync(join(home, ".yard", "snapshot.json"), { force: true });
		symlinkSync(join(outside, "snapshot-target.json"), join(home, ".yard", "snapshot.json"));
		await c.rescan();
		// The outside file's contents never enter the document.
		const all = readBlocks(entry.doc).map((b) => (b.type === "note" ? fragmentToMarkdown(entry.doc.getXmlFragment(noteFragmentName(b.id))) : "")).join("\n");
		expect(all).not.toContain("TOP SECRET");

		addBlock(entry.doc, { type: "link", x: 5, y: 5, title: "after", url: "https://example.com/after" });
		t.runner.docs.materialize(entry);
		// The snapshot was written as a real file in the workspace; nothing appeared outside and the secret is untouched.
		expect(existsSync(join(outside, "snapshot-target.json"))).toBe(false);
		expect(lstatSync(join(home, ".yard", "snapshot.json")).isSymbolicLink()).toBe(false);
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("TOP SECRET");

		// 4. fs.write through a planted symlink replaces the link instead of following it.
		symlinkSync(join(outside, "secret.txt"), join(home, "uploads-link.txt"));
		await t.call("fs.write", { root, path: "notes.txt", content: "hello", encoding: "utf8" });
		expect(t.call("fs.write", { root, path: "uploads-link.txt", content: "overwritten", encoding: "utf8" })).rejects.toThrow();
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("TOP SECRET");
		// A container slug that is a path is refused wherever it arrives.
		expect(() => t.runner.boxes.spec(t.runner.accounts.lookup(c.ref.workspaceId)!, "../../etc")).toThrow(/invalid container/);
	});
});

describe("sheets", () => {
	const SHEET = "sht_0123456789abcdefghijklmnop";
	const sheetRef = { workspaceId: WS, container: null, sheet: SHEET };

	test("a sheet is its own document, with its files under ~/sheets/<id>/", async () => {
		const loaded = await t.call("doc.load", sheetRef);
		expect(loaded.fresh).toBe(true);
		const sheet = new Y.Doc();
		Y.applyUpdate(sheet, Buffer.from(loaded.state, "base64"));
		const note = addBlock(sheet, { type: "note", x: 10, y: 10 });
		applyMarkdownToFragment(sheet.getXmlFragment(noteFragmentName(note.id)), "# Dev only\n", "user");
		await t.call("doc.apply", { ...sheetRef, update: Buffer.from(Y.encodeStateAsUpdate(sheet)).toString("base64"), author });

		const dir = join(home, "sheets", SHEET);
		await until(() => existsSync(join(dir, "canvas", `${note.id}.md`)), 4000, "sheet materialize");
		expect(existsSync(join(dir, ".yard", "canvas", `${note.id}.json`))).toBe(true);
		// Nothing of it reaches the workspace canvas (the first sheet), on disk or in its document.
		expect(existsSync(join(home, "canvas", `${note.id}.md`))).toBe(false);
		expect(readBlocks(replica).some((b) => b.id === note.id)).toBe(false);
		// What the runner says about it names the sheet, so the API routes it to that document.
		expect(events.some((e) => e.name === "canvas.dirty" && e.payload.sheet === SHEET)).toBe(true);

		// Saved into the workspace's history like the first sheet, without its live state.
		const saved = await t.call("history.save", { ...sheetRef, message: "Dev sheet", author });
		expect(saved.sha).toMatch(/^[0-9a-f]{40}$/);
		const files = (await t.call("git.diffFiles", { root, target: saved.sha! })).files.map((f) => f.path);
		expect(files).toContain(`sheets/${SHEET}/canvas/${note.id}.md`);
		expect(files.some((f) => f.startsWith(`sheets/${SHEET}/.yard/docs/`))).toBe(false);
	});

	test("a note written into a sheet's canvas/ before the sheet is opened is on it soon after, not at the next rescan", async () => {
		const early = `sht_${"early".padEnd(26, "0")}`;
		const dir = join(home, "sheets", early, "canvas");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "brief.md"), "# Brief\n\nWritten before anyone opened the sheet.\n");
		const sheet = new Y.Doc();
		const seen = events.length;
		Y.applyUpdate(sheet, Buffer.from((await t.call("doc.load", { ...sheetRef, sheet: early })).state, "base64"));
		// The rescan of the test runner is a minute away: only the look made on opening can find it this soon.
		// Updates apply idempotently, so each try replays all of them.
		const text = () => {
			for (const e of events.slice(seen)) if (e.name === "doc.update" && e.payload.sheet === early) Y.applyUpdate(sheet, Buffer.from(e.payload.update, "base64"));
			const note = readBlocks(sheet).find((b) => b.type === "note" && b.file === "canvas/brief.md");
			return note ? fragmentToMarkdown(sheet.getXmlFragment(noteFragmentName(note.id))) : "";
		};
		await until(() => text().includes("Written before anyone opened the sheet."), 4000, "the note from before the sheet was opened");
	});

	test("an id that is not a sheet id never becomes a path", async () => {
		expect(t.call("doc.load", { workspaceId: WS, container: null, sheet: "../../etc" } as never)).rejects.toThrow();
	});

	test("deleting a sheet archives its directory and commits", async () => {
		await t.call("doc.archive", { workspaceId: WS, sheet: SHEET, author });
		expect(existsSync(join(home, "sheets", SHEET))).toBe(false);
		const archived = join(home, ".yard", "archive", "sheets", SHEET);
		expect(existsSync(join(archived, "canvas"))).toBe(true);
		expect(existsSync(join(archived, ".yard", "docs"))).toBe(false);
		const log = await t.call("git.log", { root, limit: 1 });
		expect(log.commits[0]).toMatchObject({ message: "Delete sheet", author: "Alex Kim" });
	});
});
