/**
 * Two writers, one file: what the runner does when a project brings back a
 * note or a picture the workspace changed meanwhile, when a person saves a
 * file an agent rewrote, and when an agent writes a note someone is typing
 * in. Non-overlapping edits merge; overlapping ones become a conflict that
 * keeps every version, and settling it writes the result and commits it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, noteFilePath, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { ConflictRecord } from "@yard/shared/protocol";
import { containerDir } from "./fs/layout.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";

const WS = "ws_cccccccccccccccccccccccccc";
const ORG = "org_dddddddddddddddddddddddddd";
const root = { workspaceId: WS, scope: "workspace" as const };
const author = { name: "Alex Kim", email: "alex@northport.dev" };
const workspaceRef = { workspaceId: WS, container: null };

let t: TestRunner;
let home: string;
const opened: ConflictRecord[] = [];
const resolved: { id: string; resolution: string }[] = [];

const until = async (check: () => boolean | Promise<boolean>, ms = 5000, what = "condition") => {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error(`timed out waiting for ${what}`);
};

const doc = (container: string | null = null) => t.runner.docs.open({ workspaceId: WS, container });
const noteText = async (id: string, container: string | null = null) => fragmentToMarkdown((await doc(container)).doc.getXmlFragment(noteFragmentName(id)));
const setNote = async (id: string, text: string, container: string | null = null) => applyMarkdownToFragment((await doc(container)).doc.getXmlFragment(noteFragmentName(id)), text, "api");

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: ORG })).home;
	// What the runner tells the API, as the API would hear it.
	t.runner.api = {
		call: async () => {
			throw new Error("no api");
		},
		emit: (event: string, payload: unknown) => {
			if (event === "conflict.opened") opened.push((payload as { conflict: ConflictRecord }).conflict);
			if (event === "conflict.resolved") resolved.push(payload as { id: string; resolution: string });
		},
	} as never;
});
afterAll(() => t.stop());

const PLAN = "# Launch plan\n\nGoal: ship the grid.\n\nOwner: Alex\n\nDate: May\n";

describe("two projects take the same workspace note back", () => {
	let noteId: string;
	test("non-overlapping edits merge; the second take does not undo the first", async () => {
		const ws = await doc();
		noteId = addBlock(ws.doc, { type: "note", x: 0, y: 0, title: "Launch plan", by: "Alex" }, "api").id;
		await setNote(noteId, PLAN);
		for (const slug of ["grid-copy", "grid-dates"]) await t.call("container.create", { workspaceId: WS, slug, repos: [], blockIds: [noteId], attachments: [] });
		await until(async () => (await noteText(noteId, "grid-dates")) === PLAN, 5000, "the linked notes");

		await setNote(noteId, PLAN.replace("ship the grid.", "ship the grid with bulk select."), "grid-copy");
		await setNote(noteId, PLAN.replace("Date: May", "Date: June 3"), "grid-dates");
		// Meanwhile someone edits the workspace note too, elsewhere.
		await setNote(noteId, PLAN.replace("Owner: Alex", "Owner: Alex and Sam"));

		const first = await t.call("container.copyBlocks", { workspaceId: WS, slug: "grid-copy", direction: "syncBack", blockIds: [noteId], actor: { kind: "project", name: "Grid copy", container: "grid-copy" } });
		expect(first).toMatchObject({ copied: 1, merged: 1, conflicts: [] });
		const second = await t.call("container.copyBlocks", { workspaceId: WS, slug: "grid-dates", direction: "syncBack", blockIds: [noteId] });
		expect(second).toMatchObject({ copied: 1, merged: 1, conflicts: [] });
		expect(await noteText(noteId)).toBe("# Launch plan\n\nGoal: ship the grid with bulk select.\n\nOwner: Alex and Sam\n\nDate: June 3\n");

		// Taking the same thing back again changes nothing.
		expect(await t.call("container.copyBlocks", { workspaceId: WS, slug: "grid-dates", direction: "syncBack", blockIds: [noteId] })).toMatchObject({ copied: 1, merged: 0, conflicts: [] });
		expect(await noteText(noteId)).toContain("bulk select");
	});

	test("edits of the same line are a conflict: the workspace keeps its text, every version is kept, and settling it commits the result", async () => {
		const before = await noteText(noteId);
		await setNote(noteId, before.replace("Date: June 3", "Date: June 10"), "grid-copy");
		// grid-copy's starting point is its own text from its last take (still "Date: May"); both changed that line since.
		await setNote(noteId, before.replace("Date: June 3", "Date: July 1"));
		const res = await t.call("container.copyBlocks", { workspaceId: WS, slug: "grid-copy", direction: "syncBack", blockIds: [noteId], actor: { kind: "project", name: "Grid copy", container: "grid-copy" } });
		expect(res.copied).toBe(0);
		expect(res.conflicts).toHaveLength(1);
		const conflict = res.conflicts![0]!;
		expect(conflict).toMatchObject({ container: null, kind: "text", source: "sync-back", blockId: noteId, hasBase: true, theirs: { kind: "project", name: "Grid copy", container: "grid-copy" } });
		expect(opened.map((c) => c.id)).toContain(conflict.id);
		expect(await noteText(noteId)).toContain("Date: July 1");

		const sides = await t.call("conflict.read", { workspaceId: WS, id: conflict.id });
		expect(sides.ours).toContain("Date: July 1");
		expect(sides.theirs).toContain("Date: June 10");
		expect(sides.base).toContain("Date: May");
		expect((await t.call("conflict.list", { workspaceId: WS })).conflicts.map((c) => c.id)).toEqual([conflict.id]);

		// Taking it back again while it is open replaces the conflict instead of piling up a second one.
		const again = await t.call("container.copyBlocks", { workspaceId: WS, slug: "grid-copy", direction: "syncBack", blockIds: [noteId] });
		const current = again.conflicts![0]!;
		expect(resolved).toContainEqual(expect.objectContaining({ id: conflict.id, resolution: "superseded" }));
		expect((await t.call("conflict.list", { workspaceId: WS })).conflicts.map((c) => c.id)).toEqual([current.id]);

		const merged = sides.ours!.replace("Date: July 1", "Date: June 10 (July 1 at the latest)");
		const done = await t.call("conflict.resolve", { workspaceId: WS, id: current.id, resolution: { content: merged }, author });
		expect(done.path).toBe(conflict.path);
		expect(done.sha).toMatch(/^[0-9a-f]{40}$/);
		await until(async () => (await noteText(noteId)).includes("June 10 (July 1 at the latest)"), 5000, "the merged note");
		const log = await t.call("git.log", { root, limit: 1 });
		expect(log.commits[0]).toMatchObject({ author: "Alex Kim" });
		expect(log.commits[0]!.message).toStartWith("Resolved conflict in");
		expect((await t.call("conflict.list", { workspaceId: WS })).conflicts).toEqual([]);
		expect(resolved).toContainEqual(expect.objectContaining({ id: current.id, resolution: "merged" }));
		expect(t.call("conflict.read", { workspaceId: WS, id: current.id })).rejects.toThrow(/not open/);

		// The project's next change starts from what was settled: only that change comes over.
		await setNote(noteId, (await noteText(noteId, "grid-copy")).replace("Owner: Alex and Sam", "Owner: Sam"), "grid-copy");
		expect(await t.call("container.copyBlocks", { workspaceId: WS, slug: "grid-copy", direction: "syncBack", blockIds: [noteId] })).toMatchObject({ copied: 1, conflicts: [] });
		expect(await noteText(noteId)).toContain("Owner: Sam\n\nDate: June 10 (July 1");
	});
});

describe("a picture changed on both sides", () => {
	test("is a conflict with all three versions; keeping both puts the project's beside the workspace's", async () => {
		const png = (n: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, n]);
		await t.call("fs.write", { root, path: "uploads/hero.png", content: png(1).toString("base64"), encoding: "base64" });
		const ws = await doc();
		const imageId = addBlock(ws.doc, { type: "image", x: 300, y: 0, title: "Hero", file: "uploads/hero.png" }, "api").id;
		await t.call("container.create", { workspaceId: WS, slug: "hero-art", repos: [], blockIds: [imageId], attachments: [] });

		// Only the project changes it: taken back, it simply replaces the workspace's.
		writeFileSync(join(containerDir({ home }, "hero-art"), "uploads/hero.png"), png(2));
		expect(await t.call("container.copyBlocks", { workspaceId: WS, slug: "hero-art", direction: "syncBack", blockIds: [imageId] })).toMatchObject({ copied: 1, conflicts: [] });
		expect(readFileSync(join(home, "uploads/hero.png"))).toEqual(png(2));

		// Now both change it.
		writeFileSync(join(containerDir({ home }, "hero-art"), "uploads/hero.png"), png(3));
		await t.call("fs.write", { root, path: "uploads/hero.png", content: png(4).toString("base64"), encoding: "base64" });
		const res = await t.call("container.copyBlocks", { workspaceId: WS, slug: "hero-art", direction: "syncBack", blockIds: [imageId] });
		const conflict = res.conflicts![0]!;
		expect(conflict).toMatchObject({ kind: "image", path: "uploads/hero.png", blockId: imageId, hasBase: true });
		expect(readFileSync(join(home, "uploads/hero.png"))).toEqual(png(4));
		for (const [side, n] of [["base", 2], ["ours", 4], ["theirs", 3]] as const) {
			expect(Buffer.from((await t.call("conflict.blob", { workspaceId: WS, id: conflict.id, side })).content, "base64")).toEqual(png(n));
		}
		const done = await t.call("conflict.resolve", { workspaceId: WS, id: conflict.id, resolution: { pick: "both" }, author });
		expect(done.keptAs).toBe("uploads/hero-2.png");
		expect(readFileSync(join(home, "uploads/hero.png"))).toEqual(png(4));
		expect(readFileSync(join(home, "uploads/hero-2.png"))).toEqual(png(3));
	});
});

describe("a person saves a file an agent changed", () => {
	test("changes to different lines merge; the same line is a conflict that keeps the agent's version in place", async () => {
		const path = "uploads/notes.md";
		await t.call("fs.write", { root, path, content: "one\ntwo\nthree\n" });
		// The agent rewrites line one while the person, who loaded the file earlier, changes line three.
		writeFileSync(join(home, path), "ONE\ntwo\nthree\n");
		expect(await t.call("fs.write", { root, path, content: "one\ntwo\nthree!\n", base: "one\ntwo\nthree\n" })).toMatchObject({ merged: 1 });
		expect(readFileSync(join(home, path), "utf8")).toBe("ONE\ntwo\nthree!\n");

		writeFileSync(join(home, path), "ONE\ntwo (agent)\nthree!\n");
		const res = await t.call("fs.write", { root, path, content: "ONE\ntwo (Alex)\nthree!\n", base: "ONE\ntwo\nthree!\n", actor: { kind: "person", name: "Alex Kim", userId: "usr_alex" } });
		expect(res.conflicts![0]).toMatchObject({ source: "save", kind: "text", ours: { kind: "disk" }, theirs: { kind: "person", name: "Alex Kim" } });
		expect(readFileSync(join(home, path), "utf8")).toBe("ONE\ntwo (agent)\nthree!\n");
		await t.call("conflict.resolve", { workspaceId: WS, id: res.conflicts![0]!.id, resolution: { pick: "theirs" }, author });
		expect(readFileSync(join(home, path), "utf8")).toBe("ONE\ntwo (Alex)\nthree!\n");

		// Without a starting point a write is a plain write, as before.
		await t.call("fs.write", { root, path, content: "replaced\n" });
		expect(readFileSync(join(home, path), "utf8")).toBe("replaced\n");
	});
});

describe("an agent writes a note someone is typing in", () => {
	test("the two edits merge into the document; edits of the same line keep the person's and save the agent's", async () => {
		const ws = await doc();
		const id = addBlock(ws.doc, { type: "note", x: 0, y: 500, title: "Standup", by: "Alex" }, "api").id;
		await setNote(id, "# Standup\n\nAlex: grid\n\nSam: dates\n");
		const block = readBlocks(ws.doc).find((b) => b.id === id)!;
		const file = join(home, noteFilePath(block as never));
		await until(() => {
			try {
				return readFileSync(file, "utf8").includes("Sam: dates");
			} catch {
				return false;
			}
		}, 5000, "the note file");

		// Typed, and before it is written out the agent rewrites the file.
		await setNote(id, "# Standup\n\nAlex: grid, done\n\nSam: dates\n");
		writeFileSync(file, "# Standup\n\nAlex: grid\n\nSam: dates, blocked\n");
		await until(async () => (await noteText(id)) === "# Standup\n\nAlex: grid, done\n\nSam: dates, blocked\n", 5000, "the merged note");
		await until(() => readFileSync(file, "utf8") === "# Standup\n\nAlex: grid, done\n\nSam: dates, blocked\n", 5000, "the merged file");

		const count = opened.length;
		await setNote(id, "# Standup\n\nAlex: grid, done today\n\nSam: dates, blocked\n");
		writeFileSync(file, "# Standup\n\nAlex: grid, shipped\n\nSam: dates, blocked\n");
		await until(() => opened.length > count, 5000, "the conflict");
		const conflict = opened.at(-1)!;
		expect(conflict).toMatchObject({ source: "canvas", blockId: id, kind: "text", path: noteFilePath(block as never) });
		expect(await noteText(id)).toContain("grid, done today");
		const sides = await t.call("conflict.read", { workspaceId: WS, id: conflict.id });
		expect(sides.theirs).toContain("grid, shipped");
		await t.call("conflict.resolve", { workspaceId: WS, id: conflict.id, resolution: { pick: "theirs" }, author });
		await until(async () => (await noteText(id)).includes("grid, shipped"), 5000, "the agent's text in the note");
	});
});

describe("a file copied into a project and copied back", () => {
	test("goes back to its own name, merged with what the workspace did; a clash is a conflict", async () => {
		await t.call("fs.write", { root, path: "uploads/brief.md", content: "Title\n\nBody\n\nFooter\n" });
		await t.call("container.create", { workspaceId: WS, slug: "brief-edit", repos: [], blockIds: [], attachments: [] });
		const project = { workspaceId: WS, scope: "container" as const, container: "brief-edit" };
		const copied = await t.call("fs.transfer", { from: root, fromPath: "uploads/brief.md", to: project, toDir: "uploads", move: false });
		expect(copied.path).toBe("uploads/brief.md");

		writeFileSync(join(containerDir({ home }, "brief-edit"), "uploads/brief.md"), "Title\n\nBody, longer\n\nFooter\n");
		await t.call("fs.write", { root, path: "uploads/brief.md", content: "Title, final\n\nBody\n\nFooter\n" });
		const back = await t.call("fs.transfer", { from: project, fromPath: "uploads/brief.md", to: root, toDir: "uploads", move: false });
		expect(back).toMatchObject({ path: "uploads/brief.md", merged: 1, conflicts: [] });
		expect(readFileSync(join(home, "uploads/brief.md"), "utf8")).toBe("Title, final\n\nBody, longer\n\nFooter\n");

		writeFileSync(join(containerDir({ home }, "brief-edit"), "uploads/brief.md"), "Title\n\nBody, longer\n\nFooter (project)\n");
		await t.call("fs.write", { root, path: "uploads/brief.md", content: "Title, final\n\nBody, longer\n\nFooter (workspace)\n" });
		const clash = await t.call("fs.transfer", { from: project, fromPath: "uploads/brief.md", to: root, toDir: "uploads", move: true });
		expect(clash.conflicts![0]).toMatchObject({ source: "transfer", path: "uploads/brief.md" });
		// Moved away from the project, yet nothing is lost: the project's version is in the conflict.
		expect((await t.call("conflict.read", { workspaceId: WS, id: clash.conflicts![0]!.id })).theirs).toContain("Footer (project)");
		await t.call("conflict.resolve", { workspaceId: WS, id: clash.conflicts![0]!.id, resolution: { pick: "ours" }, author });
		expect(readFileSync(join(home, "uploads/brief.md"), "utf8")).toContain("Footer (workspace)");
	});
});
