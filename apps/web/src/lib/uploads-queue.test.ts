// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { UploadOptions } from "#lib/uploads.ts";
import { UploadQueue } from "./uploads-queue.svelte.ts";

function deferred() {
	const calls: { name: string; options: UploadOptions; resolve: (path: string) => void; reject: (err: Error) => void }[] = [];
	const upload = (_project: string, file: File, options: UploadOptions) =>
		new Promise<{ path: string }>((resolve, reject) => {
			calls.push({ name: file.name, options, resolve: (path) => resolve({ path }), reject });
		});
	return { calls, upload };
}

const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("UploadQueue", () => {
	test("a few at a time, with progress, and the batch's paths once all have ended", async () => {
		const { calls, upload } = deferred();
		const q = new UploadQueue(upload, 2);
		let done: string[] | null = null;
		q.add("p1", [file("a"), file("b"), file("c")], (paths) => (done = paths));
		expect(calls.map((c) => c.name)).toEqual(["a", "b"]);
		expect(q.active).toBe(3);
		calls[0]!.options.onProgress?.(0.5);
		expect(q.entries[0]!.progress).toBe(0.5);
		calls[0]!.resolve("uploads/a");
		await tick();
		expect(calls.map((c) => c.name)).toEqual(["a", "b", "c"]);
		calls[1]!.reject(new Error("full"));
		calls[2]!.resolve("uploads/c");
		await tick();
		expect(done!).toEqual(["uploads/a", "uploads/c"]);
		expect(q.failed).toBe(1);
		expect(q.entries[1]!.error).toBe("full");
	});

	test("cancel aborts the upload in flight; retry sends it again", async () => {
		const { calls, upload } = deferred();
		const q = new UploadQueue(upload);
		const got: string[][] = [];
		q.add("p1", [file("a")], (paths) => got.push(paths));
		const id = q.entries[0]!.id;
		q.cancel(id);
		expect(calls[0]!.options.signal?.aborted).toBe(true);
		expect(q.entries[0]!.status).toBe("cancelled");
		q.retry(id);
		await tick();
		expect(calls).toHaveLength(2);
		calls[1]!.resolve("uploads/a");
		await tick();
		expect(q.entries[0]!.status).toBe("done");
		expect(got).toEqual([["uploads/a"]]);
		q.clear();
		expect(q.entries).toEqual([]);
	});
});
