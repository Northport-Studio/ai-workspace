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

	test("a picture shows its thumbnail with its chip, before the upload is in", () => {
		const files = new ComposerAttachments(() => "ws_1");
		files.attach([new File([new Uint8Array(2048)], "shot.png", { type: "image/png" })]);
		expect(files.items[0]).toMatchObject({ kind: "image", size: 2048, progress: 0 });
		expect(files.items[0]!.thumb).toStartWith("blob:");
		expect(files.items[0]!.path).toBeUndefined();
	});

	test("taking a file off, clearing the draft or sending it frees its picture's object URL", () => {
		const revoked: string[] = [];
		const revoke = URL.revokeObjectURL;
		URL.revokeObjectURL = (url: string) => void revoked.push(url);
		try {
			const files = new ComposerAttachments(() => "ws_1");
			files.attach([new File(["x"], "a.png", { type: "image/png" }), new File(["y"], "b.jpg", { type: "image/jpeg" }), new File(["z"], "c.webp", { type: "image/webp" })]);
			const [a, b, c] = files.items.map((item) => item.thumb!);
			files.remove(files.items[0]!.id);
			expect(revoked).toEqual([a]);
			files.release([files.items[0]!]);
			expect(revoked).toEqual([a, b]);
			files.clear();
			expect(revoked).toEqual([a, b, b, c]);
			expect(files.items).toEqual([]);
		} finally {
			URL.revokeObjectURL = revoke;
		}
	});

	test("a text file's first lines follow its chip", async () => {
		const files = new ComposerAttachments(() => "ws_1");
		files.attach([new File(["a,b\n1,2\n"], "data.csv", { type: "text/csv" })]);
		expect(files.items[0]).toMatchObject({ kind: "text", size: 8 });
		await tick();
		await tick();
		expect(files.items[0]!.excerpt).toBe("a,b\n1,2\n");
	});

	test("a picture of the workspace named with @ loads its thumbnail from the workspace", () => {
		const files = new ComposerAttachments(
			() => "ws_1",
			(path) => `https://api/file?path=${path}`,
		);
		files.mention("shots/today.png");
		files.mention("docs/plan.md");
		expect(files.items[0]).toMatchObject({ kind: "image", thumb: "https://api/file?path=shots/today.png" });
		expect(files.items[1]).toMatchObject({ kind: "text" });
		expect(files.items[1]!.thumb).toBeUndefined();
	});

	test("a file of the workspace named with @ is attached as it is, once", () => {
		const files = new ComposerAttachments(() => "ws_1");
		files.mention("docs/plan.md");
		files.mention("docs/plan.md");
		expect(files.items).toHaveLength(1);
		expect(files.items[0]).toMatchObject({ name: "plan.md", path: "docs/plan.md" });
	});
});
