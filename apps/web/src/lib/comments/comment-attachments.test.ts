// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";

/** Each upload waits for the test, then resolves with the path it is told. */
const calls: { done: (path: string) => void }[] = [];
const realUploads = await import("#lib/uploads.ts");
mock.module("#lib/uploads.ts", () => ({
	...realUploads,
	uploadFile: (_ws: string, file: File) => new Promise((resolve) => calls.push({ done: (path) => resolve({ path, size: file.size }) })),
}));
const { CommentAttachments } = await import("./comment-attachments.svelte.ts");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function field() {
	const toasts: string[] = [];
	const files = new CommentAttachments({ workspaceId: () => "ws_1", toast: (text) => toasts.push(text), self: () => "blk_self", sheetId: () => "sht_1" });
	return { files, toasts };
}

describe("what a comment being written attaches", () => {
	test("docs, blocks and workspace files attach once; the block commented on, a repo's file and a project do not", () => {
		const { files, toasts } = field();
		files.addRefs([
			{ kind: "doc", id: "doc_aaaaaa", label: "Launch" },
			{ kind: "doc", id: "doc_aaaaaa", label: "Launch" },
			{ kind: "block", id: "blk_other", label: "Note", blockType: "note" },
			{ kind: "file", id: "f", label: "a.md", path: "notes/a.md" },
		] as never);
		expect(files.ready()).toEqual([
			{ kind: "doc", id: "doc_aaaaaa", name: "Launch" },
			{ kind: "block", id: "blk_other", sheetId: "sht_1", blockType: "note", name: "Note" },
			{ kind: "file", path: "notes/a.md", name: "a.md" },
		]);
		expect(toasts).toEqual([]);
		files.addRefs([{ kind: "block", id: "blk_self", label: "Me" }, { kind: "file", id: "r", label: "x.ts", path: "src/x.ts", repoId: "repo_1" }, { kind: "project", id: "ctr_1", label: "P" }] as never);
		expect(files.items).toHaveLength(3);
		expect(toasts).toEqual(["Only files, docs and blocks can be attached to a comment."]);
	});

	test("a file is not ready until its upload is in", async () => {
		const { files } = field();
		files.addFiles([new File(["x"], "sketch.png")]);
		expect(files.ready()).toBeNull();
		calls.at(-1)!.done("uploads/sketch.png");
		await tick();
		expect(files.ready()).toEqual([{ kind: "file", path: "uploads/sketch.png", name: "sketch.png" }]);
		files.clear();
		expect(files.ready()).toEqual([]);
	});
});
