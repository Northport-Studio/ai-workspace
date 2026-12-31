// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { changedLines, RawEditState, rawTreeRows, type RawEditIO } from "./raw.svelte.ts";
import { rawCrumbs } from "./object-page.svelte.ts";

const META = JSON.stringify({ schema: "yard/doc@1", id: "doc_abcdefgh12", title: "Recorder spec" }, null, 2);

function fakeIO(answer: "ok" | "conflict" = "ok") {
	const saves: { path: string; content: string; baseMtimeMs?: number }[] = [];
	const io: RawEditIO = {
		tree: async () => ({
			files: [
				{ path: "index.md", dir: false, size: 12, schema: null, mtimeMs: 1 },
				{ path: ".meta", dir: true, size: 0, schema: null },
				{ path: ".meta/meta.json", dir: false, size: META.length, schema: "yard/doc@1", mtimeMs: 5 },
				{ path: "assets", dir: true, size: 0, schema: null },
			],
		}),
		file: async (_id, path) => ({ content: path === ".meta/meta.json" ? META : "# Recorder spec", encoding: "utf8", truncated: false, mtimeMs: path === ".meta/meta.json" ? 5 : 1 }),
		save: async (_id, path, body) => {
			saves.push({ path, content: body.content, baseMtimeMs: body.baseMtimeMs });
			return answer === "ok" ? { ok: true, size: body.content.length, mtimeMs: 9 } : { ok: false, reason: "conflict", errors: [], mtimeMs: 7 };
		},
	};
	return { io, saves };
}

async function opened(io: RawEditIO) {
	const state = new RawEditState(io, () => "doc");
	state.setObject("obj_1");
	await state.toggle(true);
	return state;
}

describe("raw edit", () => {
	test("opens on the identity file, folders first in the tree", async () => {
		const { io } = fakeIO();
		const state = await opened(io);
		expect(state.path).toBe(".meta/meta.json");
		expect(state.schema).toBe("yard/doc@1");
		expect(rawTreeRows(state.entries).map((r) => r.path)).toEqual([".meta", ".meta/meta.json", "assets", "index.md"]);
		expect(state.summary.files).toBe(2);
	});

	test("an invalid file cannot be saved: nothing is written", async () => {
		const { io, saves } = fakeIO();
		const state = await opened(io);
		state.edit(META.replace('"yard/doc@1"', '"yard/doc@9"'));
		expect(state.isDirty(".meta/meta.json")).toBe(true);
		expect(state.issues.length).toBeGreaterThan(0);
		expect(state.canSave).toBe(false);
		expect(await state.save()).toBe(false);
		state.edit("{ not json");
		expect(state.issues[0]?.message).toContain("not valid JSON");
		expect(await state.save()).toBe(false);
		expect(saves).toEqual([]);
	});

	test("a valid edit saves with the mtime it was opened at; Revert drops an edit", async () => {
		const { io, saves } = fakeIO();
		const state = await opened(io);
		state.edit(META.replace("Recorder spec", "Recorder"));
		expect(state.changes).toBe(1);
		expect(await state.save()).toBe(true);
		expect(saves).toEqual([{ path: ".meta/meta.json", content: META.replace("Recorder spec", "Recorder"), baseMtimeMs: 5 }]);
		expect(state.isDirty(".meta/meta.json")).toBe(false);
		await state.open("index.md");
		state.edit("# Other");
		expect(state.dirtyPaths).toEqual(["index.md"]);
		state.revert();
		expect(state.text).toBe("# Recorder spec");
		expect(state.dirtyPaths).toEqual([]);
	});

	test("a conflict is said, and the edit stays", async () => {
		const { io } = fakeIO("conflict");
		const state = await opened(io);
		await state.open("index.md");
		state.edit("# Mine");
		expect(await state.save()).toBe(false);
		expect(state.refused).toContain("changed since");
		expect(state.isDirty("index.md")).toBe(true);
	});
});

describe("raw tree, gutter and crumbs", () => {
	test("folders carry their entry count, and .meta is named as Yard's", () => {
		const rows = rawTreeRows([
			{ path: ".meta", dir: true, size: 0, schema: null },
			{ path: ".meta/meta.json", dir: false, size: 10, schema: "yard/doc@1" },
			{ path: ".meta/comments.json", dir: false, size: 4, schema: null },
			{ path: "assets", dir: true, size: 0, schema: null },
			{ path: "index.md", dir: false, size: 3, schema: null },
		]);
		expect(rows.find((r) => r.path === ".meta")).toMatchObject({ children: 2, note: "Yard meta" });
		expect(rows.find((r) => r.path === "assets")).toMatchObject({ children: 0 });
		expect(rows.find((r) => r.path === "assets")?.note).toBeUndefined();
		expect(rows.find((r) => r.path === "index.md")?.children).toBeUndefined();
	});

	test("changed lines: only the edited span, not everything after an insert", () => {
		expect(changedLines("a\nb\nc", "a\nb\nc")).toEqual([]);
		expect(changedLines("a\nb\nc", "a\nB\nc")).toEqual([2]);
		expect(changedLines("a\nb\nc", "a\nx\ny\nb\nc")).toEqual([2, 3]);
		expect(changedLines("a\nb\nc", "a\nc")).toEqual([2]);
		expect(changedLines("a\nb", "a\nb\nc")).toEqual([3]);
	});

	test("raw crumbs go on to the open file", () => {
		const crumbs = [{ label: "Shed", href: "/o/shed" }, { label: "recorder-spec.ydoc" }];
		expect(rawCrumbs(crumbs, ".meta/meta.json").map((c) => c.label)).toEqual(["Shed", "recorder-spec.ydoc", ".meta", "meta.json"]);
		expect(rawCrumbs(crumbs, null)).toEqual(crumbs);
	});
});
