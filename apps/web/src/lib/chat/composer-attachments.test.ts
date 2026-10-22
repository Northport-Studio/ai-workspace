// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";

/** Each upload waits for the test: it reports progress, then resolves or fails as told. */
const calls: { file: File; progress: (fraction: number) => void; done: (path: string) => void; fail: (err: Error) => void }[] = [];
mock.module("#lib/uploads.ts", () => ({
	uploadFile: (_ws: string, file: File, options: { onProgress?: (fraction: number) => void }) =>
		new Promise((resolve, reject) => calls.push({ file, progress: (f) => options.onProgress?.(f), done: (path) => resolve({ path, size: file.size }), fail: reject })),
}));
const { ComposerAttachments } = await import("./composer-attachments.svelte.ts");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("what a prompt box attaches", () => {
	test("progress stays under 1 until the workspace has the file; then the file has its path", async () => {
		const files = new ComposerAttachments(() => "ws_1");
		files.attach([new File(["x"], "a.png")]);
		calls.at(-1)!.progress(1);
		expect(files.items[0]!.progress).toBe(0.99);
		expect(files.uploading).toBe(true);
		calls.at(-1)!.done("uploads/a.png");
		await tick();
		expect(files.items[0]).toMatchObject({ name: "a.png", path: "uploads/a.png", progress: undefined });
		expect(files.paths).toEqual(["uploads/a.png"]);
	});

	test("a file that does not go up stays with why, out of the message, and Retry tries it again", async () => {
		const files = new ComposerAttachments(() => "ws_1");
		files.attach([new File(["x"], "b.pdf")]);
		calls.at(-1)!.fail(new Error("offline"));
		await tick();
		expect(files.items[0]!.error).toContain("Upload stopped");
		expect(files.uploading).toBe(false);
		expect(files.paths).toEqual([]);
		files.retry(files.items[0]!.id);
		expect(calls.at(-1)!.file.name).toBe("b.pdf");
		calls.at(-1)!.done("uploads/b.pdf");
		await tick();
		expect(files.items[0]).toMatchObject({ path: "uploads/b.pdf", error: undefined });
	});

	test("a file of the workspace named with @ is attached as it is, once", () => {
		const files = new ComposerAttachments(() => "ws_1");
		files.mention("docs/plan.md");
		files.mention("docs/plan.md");
		expect(files.items).toHaveLength(1);
		expect(files.items[0]).toMatchObject({ name: "plan.md", path: "docs/plan.md" });
	});
});
