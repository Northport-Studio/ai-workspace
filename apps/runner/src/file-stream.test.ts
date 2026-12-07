import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * Files larger than one link frame (16 MB) move in chunks, and nothing too large for a frame closes the link: a
 * 49 MB attachment once came back as "The runner disconnected." and took every other call on that runner with it.
 */

let stack: TestStack;
let alex: Person;
let orgId: string;
let runner: { runnerId: string; test: TestRunner };
let wsId: string;
let home: string;

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId, "northport-gpu-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Builds", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "provisioning");
	home = runner.test.runner.account(wsId).home;
	mkdirSync(join(home, "uploads"), { recursive: true });
});
afterAll(async () => {
	await stack.stop();
});

const fileUrl = (path: string) => `/v1/workspaces/${wsId}/file?path=${encodeURIComponent(path)}&download=1`;
const online = () => stack.api.deps.links.isOnline(runner.runnerId);
const root = () => ({ workspaceId: wsId, scope: "workspace" as const });

describe("downloads stream from the runner", () => {
	test("a 49 MB file arrives whole, while other calls on the runner keep being answered", async () => {
		const data = randomBytes(49 * 1024 * 1024);
		writeFileSync(join(home, "uploads", "Yard-setup.exe"), data);
		const download = alex.request(fileUrl("uploads/Yard-setup.exe"));
		// Asked while the file is on its way: answered, not failed with the link.
		const stat = await stack.api.deps.links.call(runner.runnerId, "fs.stat", { root: root(), path: "uploads/Yard-setup.exe" });
		expect(stat.exists).toBe(true);
		const res = await download;
		expect(res.status).toBe(200);
		expect(res.headers.get("content-disposition")).toStartWith('attachment; filename="Yard-setup.exe"');
		const body = Buffer.from(await res.arrayBuffer());
		expect(body.length).toBe(data.length);
		expect(body.equals(data)).toBe(true);
		expect(online()).toBe(true);
	}, 60_000);

	test("empty and 1 MB files, byte for byte", async () => {
		for (const size of [0, 1024 * 1024, 1024 * 1024 + 1]) {
			const data = randomBytes(size);
			writeFileSync(join(home, "uploads", `f${size}.bin`), data);
			const res = await alex.request(fileUrl(`uploads/f${size}.bin`));
			expect(res.status).toBe(200);
			expect(Buffer.from(await res.arrayBuffer()).equals(data)).toBe(true);
		}
	});

	test("missing files, directories and links are refused before any byte is sent", async () => {
		expect((await alex.request(fileUrl("uploads/nope.bin"))).status).toBe(404);
		expect((await alex.request(fileUrl("uploads"))).status).toBe(400);
		symlinkSync("/etc/passwd", join(home, "uploads", "passwd"));
		const link = await alex.request(fileUrl("uploads/passwd"));
		expect(link.status).toBe(400);
		expect(await link.text()).not.toContain("root:");
		expect(online()).toBe(true);
	});

	test("a 200 MB download never holds up other calls on the runner", async () => {
		const data = randomBytes(200 * 1024 * 1024);
		writeFileSync(join(home, "uploads", "dataset.bin"), data);
		const res = await alex.request(fileUrl("uploads/dataset.bin"));
		expect(res.status).toBe(200);
		const hash = createHash("sha256");
		let bytes = 0;
		let calls = 0;
		const reader = res.body!.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			hash.update(value);
			bytes += value.length;
			// Every few MB, the runner answers something else in between, quickly.
			if (bytes % (16 * 1024 * 1024) < value.length) {
				const started = Date.now();
				await stack.api.deps.links.call(runner.runnerId, "fs.stat", { root: root(), path: "uploads" });
				expect(Date.now() - started).toBeLessThan(2_000);
				calls++;
			}
		}
		expect(bytes).toBe(data.length);
		expect(hash.digest("hex")).toBe(createHash("sha256").update(data).digest("hex"));
		expect(calls).toBeGreaterThan(5);
		expect(online()).toBe(true);
	}, 120_000);

	test("a download the browser drops stops the runner's reading and leaves the link up", async () => {
		const path = join(home, "uploads", "big.bin");
		writeFileSync(path, randomBytes(30 * 1024 * 1024));
		const res = await alex.request(fileUrl("uploads/big.bin"));
		const reader = res.body!.getReader();
		await reader.read();
		// The runner runs in this process: its descriptor on the file is one of ours until it lets go.
		const open = () => readdirSync("/proc/self/fd").some((fd) => {
			try {
				return readlinkSync(`/proc/self/fd/${fd}`) === path;
			} catch {
				return false;
			}
		});
		expect(open()).toBe(true);
		await reader.cancel();
		await until(async () => !open(), 5_000, "the runner closing the file");
		expect((await stack.api.deps.links.call(runner.runnerId, "fs.stat", { root: root(), path: "uploads/big.bin" })).exists).toBe(true);
		expect(online()).toBe(true);
	});
});

describe("a runner without the file streams", () => {
	test("serves files up to 10 MB in one read and refuses larger ones with an update message", async () => {
		// What an older runner said in its hello.
		const conn = (stack.api.deps.links as unknown as { connections: Map<string, { version: string }> }).connections.get(runner.runnerId)!;
		const version = conn.version;
		conn.version = "0.56.0";
		try {
			const small = randomBytes(3 * 1024 * 1024);
			writeFileSync(join(home, "uploads", "small.bin"), small);
			const ok = await alex.request(fileUrl("uploads/small.bin"));
			expect(ok.status).toBe(200);
			expect(Buffer.from(await ok.arrayBuffer()).equals(small)).toBe(true);
			writeFileSync(join(home, "uploads", "eleven.bin"), randomBytes(11 * 1024 * 1024));
			const refused = await alex.request(fileUrl("uploads/eleven.bin"));
			expect(refused.status).toBe(413);
			expect(await refused.text()).toContain("Update the computer");
			expect(online()).toBe(true);
		} finally {
			conn.version = version;
		}
	});
});

describe("relayed uploads go to the runner in chunks", () => {
	test("a 40 MB upload is written whole and atomically", async () => {
		const data = randomBytes(40 * 1024 * 1024);
		const ticket = await alex.json<{ mode: string; url: string; path: string }>(`/v1/workspaces/${wsId}/uploads`, { json: { name: "capture.mp4", size: data.length, contentType: "video/mp4" } });
		expect(ticket.mode).toBe("relay");
		const put = await fetch(ticket.url, { method: "PUT", headers: { origin: ORIGIN, cookie: alex.cookie }, body: data });
		expect(put.status).toBe(200);
		expect(await put.json()).toEqual({ path: ticket.path, size: data.length });
		expect(readFileSync(join(home, ticket.path)).equals(data)).toBe(true);
		expect(online()).toBe(true);
	}, 60_000);

	test("a body other than the size announced writes nothing", async () => {
		const ticket = await alex.json<{ url: string; path: string }>(`/v1/workspaces/${wsId}/uploads`, { json: { name: "short.bin", size: 10, contentType: "application/octet-stream" } });
		const put = await fetch(ticket.url, { method: "PUT", headers: { origin: ORIGIN, cookie: alex.cookie }, body: new Uint8Array(12) });
		expect(put.status).toBe(413);
		expect(existsSync(join(home, ticket.path))).toBe(false);
	});
});

describe("a message too large for the link fails alone", () => {
	test("a 20 MB answer is refused as too_large and the runner stays connected", async () => {
		writeFileSync(join(home, "uploads", "twenty.bin"), randomBytes(20 * 1024 * 1024));
		const call = stack.api.deps.links.call(runner.runnerId, "fs.read", { root: root(), path: "uploads/twenty.bin", encoding: "base64", maxBytes: 25 * 1024 * 1024 }, { timeoutMs: 30_000 });
		await expect(call).rejects.toMatchObject({ code: "too_large" });
		expect(online()).toBe(true);
		expect((await stack.api.deps.links.call(runner.runnerId, "fs.stat", { root: root(), path: "uploads/twenty.bin" })).exists).toBe(true);
	});

	test("a 20 MB request is refused by the API before it is sent", async () => {
		const call = stack.api.deps.links.call(runner.runnerId, "fs.write", { root: root(), path: "uploads/never.bin", content: "A".repeat(20 * 1024 * 1024), encoding: "base64" });
		await expect(call).rejects.toMatchObject({ code: "too_large", status: 413 });
		expect(existsSync(join(home, "uploads", "never.bin"))).toBe(false);
		expect(online()).toBe(true);
	});
});
