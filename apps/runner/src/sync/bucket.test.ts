import { describe, expect, it } from "bun:test";
import { presign } from "@yard/shared/s3";
import { signedCopy, signedRemove } from "./bucket.ts";
import type { SignRequest } from "./engine.ts";

describe("signed bucket copy and delete", () => {
	const signed: SignRequest[][] = [];
	const sign = async (_ws: string, items: SignRequest[]) => {
		signed.push(items);
		return {
			configured: true,
			urls: items.map((i) => ({ path: i.path, url: `http://bucket/${i.path}`, ...(i.op === "copy" ? { headers: { "x-amz-copy-source": `/b/${i.from}` } } : {}) })),
		};
	};

	it("copies with the signed copy header and reports only confirmed copies", async () => {
		const calls: { url: string; init: RequestInit }[] = [];
		const fetchFn = (async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			if (url.endsWith("bad")) return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 200 });
			return new Response("<CopyObjectResult/>", { status: 200 });
		}) as unknown as typeof fetch;
		const done = await signedCopy(sign, fetchFn)("ws_1", [
			{ from: "files/a", to: "files/b" },
			{ from: "files/c", to: "files/bad" },
		]);
		expect(done).toEqual(["files/b"]);
		expect(signed.at(-1)).toEqual([
			{ op: "copy", path: "files/b", from: "files/a" },
			{ op: "copy", path: "files/bad", from: "files/c" },
		]);
		expect(calls[0]!.init.method).toBe("PUT");
		expect((calls[0]!.init.headers as Record<string, string>)["x-amz-copy-source"]).toBe("/b/files/a");
	});

	it("does not copy with a URL signed without the copy header", async () => {
		const old = async (_ws: string, items: SignRequest[]) => ({ configured: true, urls: items.map((i) => ({ path: i.path, url: `http://bucket/${i.path}` })) });
		let called = 0;
		const done = await signedCopy(old, (async () => (called++, new Response(""))) as unknown as typeof fetch)("ws_1", [{ from: "files/a", to: "files/b" }]);
		expect(done).toEqual([]);
		expect(called).toBe(0);
	});

	it("deletes each key, a missing one included", async () => {
		const deleted: string[] = [];
		const fetchFn = (async (url: string, init: RequestInit) => (deleted.push(`${init.method} ${url}`), new Response(null, { status: 404 }))) as unknown as typeof fetch;
		await signedRemove(sign, fetchFn)("ws_1", ["files/a"]);
		expect(deleted).toEqual(["DELETE http://bucket/files/a"]);
		expect(signed.at(-1)).toEqual([{ op: "delete", path: "files/a" }]);
	});

	it("presign signs extra headers", () => {
		const config = { endpoint: "https://s3.example.com", region: "auto", bucket: "b", accessKeyId: "AK", secretAccessKey: "SK" };
		const now = new Date("2026-01-01T00:00:00Z");
		const plain = presign(config, { method: "PUT", key: "k", expiresIn: 60, now });
		const copy = presign(config, { method: "PUT", key: "k", expiresIn: 60, now, headers: { "x-amz-copy-source": "/b/old" } });
		expect(plain).toContain("X-Amz-SignedHeaders=host&");
		expect(copy).toContain("X-Amz-SignedHeaders=host%3Bx-amz-copy-source&");
		expect(copy.split("X-Amz-Signature=")[1]).not.toBe(plain.split("X-Amz-Signature=")[1]);
	});
});
