import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxManager } from "./box/manager.ts";
import { docIds, readBlocks } from "@yard/shared/canvas";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, type TestStack, until } from "./testing/stack.ts";

const WS = "ws_screen00000000000000000000";
let t: TestRunner;
let home: string;
let site: ReturnType<typeof Bun.serve>;

// Needs a browser on this machine; the box image always has one.
const browser = process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const modules = join(import.meta.dir, "..", "..", "..", "node_modules", ".bun");
const playwright = existsSync(modules) ? readdirSync(modules).find((d) => d.startsWith("playwright-core@")) : undefined;
const canCapture = !!browser && !!playwright;
// A recording also needs Playwright's own ffmpeg build (the box image installs it under PLAYWRIGHT_BROWSERS_PATH).
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache", "ms-playwright");
const canRecord = canCapture && existsSync(browsers) && readdirSync(browsers).some((d) => d.startsWith("ffmpeg-"));

beforeAll(async () => {
	if (playwright) process.env.NODE_PATH = join(modules, playwright, "node_modules");
	if (canRecord) process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	site = Bun.serve({
		port: 0,
		fetch(req) {
			const path = new URL(req.url).pathname;
			if (path === "/blank") return new Response("<!doctype html><title>blank</title><body></body>", { headers: { "content-type": "text/html" } });
			if (path === "/wide") return new Response('<!doctype html><body><div style="width:3000px">wide</div><script>console.error("boom")</script></body>', { headers: { "content-type": "text/html" } });
			return new Response("<!doctype html><title>ok</title><body><h1>Asset library</h1><p>12 assets</p></body>", { headers: { "content-type": "text/html" } });
		},
	});
});
afterAll(async () => {
	await site.stop(true);
	await t.stop();
});

describe("screenshots", () => {
	test.skipIf(!canCapture)(
		"a URL is captured inside the box and saved under uploads/",
		async () => {
			const shot = await t.call("screen.capture", { workspaceId: WS, mode: "url", url: `http://localhost:${site.port}/`, width: 800, height: 600 });
			expect(shot.path).toMatch(/^uploads\/screenshot-\d{8}-\d{6}\.png$/);
			expect(shot).toMatchObject({ width: 800, height: 600, warnings: [] });
			expect(existsSync(join(home, shot.path))).toBe(true);
		},
		60_000,
	);

	test.skipIf(!canCapture)(
		"a blank page, overflow and console errors are reported with the picture",
		async () => {
			const blank = await t.call("screen.capture", { workspaceId: WS, mode: "url", url: `http://localhost:${site.port}/blank`, width: 800, height: 600 });
			expect(blank.warnings).toEqual(["The page rendered blank: no visible text or images."]);
			const wide = await t.call("screen.capture", { workspaceId: WS, mode: "url", url: `http://localhost:${site.port}/wide`, width: 800, height: 600 });
			expect(wide.warnings.some((w) => w.includes("wider than the viewport"))).toBe(true);
			expect(wide.warnings).toContain("Console error: boom");
		},
		60_000,
	);

	test("only http(s) URLs are accepted, and a failure says why", async () => {
		expect(t.call("screen.capture", { workspaceId: WS, mode: "url", url: "file:///etc/passwd" })).rejects.toThrow(/http\(s\) URL/);
		expect(t.call("screen.capture", { workspaceId: WS, mode: "url" })).rejects.toThrow(/http\(s\) URL/);
		expect(t.call("screen.capture", { workspaceId: WS, container: "../x", mode: "screen" })).rejects.toThrow();
	});
});

describe("recordings (W13)", () => {
	test.skipIf(!canRecord)(
		"a URL is recorded inside the box as a WebM under uploads/",
		async () => {
			const video = await t.call("screen.record", { workspaceId: WS, mode: "url", url: `http://localhost:${site.port}/`, width: 640, height: 480, seconds: 1 });
			expect(video.path).toMatch(/^uploads\/recording-\d{8}-\d{6}\.webm$/);
			expect(video).toMatchObject({ width: 640, height: 480, seconds: 1, warnings: [] });
			expect(existsSync(join(home, video.path))).toBe(true);
		},
		90_000,
	);

	test("only http(s) URLs are recorded, and a project outside the workspace is refused", async () => {
		expect(t.call("screen.record", { workspaceId: WS, mode: "url", url: "file:///etc/passwd", seconds: 1 })).rejects.toThrow(/http\(s\) URL/);
		expect(t.call("screen.record", { workspaceId: WS, mode: "url", seconds: 1 })).rejects.toThrow(/http\(s\) URL/);
		expect(t.call("screen.record", { workspaceId: WS, container: "../x", mode: "screen", seconds: 1 })).rejects.toThrow();
		expect(t.call("screen.record", { workspaceId: WS, mode: "url", url: "http://x", seconds: 600 })).rejects.toThrow();
	});
});

describe("GPU preference", () => {
	test("is remembered per workspace and only used when the machine has a GPU", async () => {
		const account = t.runner.accounts.lookup(WS)!;
		const boxes = t.runner.boxes;
		expect(boxes.spec(account, null).gpu).toBe(false);
		await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x", gpu: true });
		// No GPU on this machine: asking for one must not make `docker run` fail.
		expect(boxes.spec(account, null).gpu).toBe(false);
		boxes.gpuAvailable = true;
		expect(boxes.spec(account, null).gpu).toBe(true);
		expect(boxes.spec(account, "bulk-select").gpu).toBe(true);
		// A new manager over the same data directory (a runner restart) still knows.
		const again = new BoxManager({ dataDir: t.dataDir, boxIdleMinutes: 0 }, t.runner.driver);
		again.gpuAvailable = true;
		expect(again.spec(account, null).gpu).toBe(true);
		await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x", gpu: false });
		expect(boxes.spec(account, null).gpu).toBe(false);
	});
});

describe("KVM preference", () => {
	test("workspace.provision records it, and changing GPU or Docker leaves it as it is", async () => {
		const account = t.runner.accounts.lookup(WS)!;
		const boxes = t.runner.boxes;
		boxes.kvmGid = 993;
		try {
			expect(boxes.spec(account, null).kvm).toBeUndefined();
			await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x", kvm: true });
			expect(boxes.spec(account, null).kvm).toEqual({ gid: 993 });
			await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x", gpu: true });
			await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x", gpu: false, docker: false });
			expect(boxes.spec(account, "bulk-select").kvm).toEqual({ gid: 993 });
			await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x", kvm: false });
			expect(boxes.spec(account, null).kvm).toBeUndefined();
		} finally {
			boxes.kvmGid = null;
		}
	});
});

describe("through the API", () => {
	let stack: TestStack;
	afterAll(() => stack?.stop());

	test.skipIf(!canCapture)(
		"an editor captures a URL and the picture lands on the canvas",
		async () => {
			stack = await bootStack();
			const alex = await stack.signUp("alex@northport.dev", "Alex K");
			const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
			const { runnerId } = await stack.startRunner(alex, orgId);
			const wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } })).id;
			await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");

			const shot = await alex.json<{ path: string; blockId: string; warnings: string[]; width: number }>(`/v1/workspaces/${wsId}/screenshots`, { json: { mode: "url", url: `http://localhost:${site.port}/`, width: 640, height: 480 } });
			expect(shot).toMatchObject({ width: 640, warnings: [] });
			const blocks = await stack.api.deps.rooms.read(docIds.workspace(wsId), runnerId, (doc) => readBlocks(doc));
			expect(blocks.find((b) => b.id === shot.blockId)).toMatchObject({ type: "image", file: shot.path, by: "Alex K" });
			// The file is served like any other upload.
			const raw = await alex.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(shot.path)}`);
			expect([raw.status, raw.headers.get("content-type")]).toEqual([200, "image/png"]);

			// Outsiders are refused by the authz matrix (apps/api/src/v1/authz.test.ts).
			expect((await alex.request(`/v1/workspaces/${wsId}/screenshots`, { json: { mode: "url", url: "javascript:alert(1)" } })).status).toBe(400);
			expect((await alex.request(`/v1/workspaces/${wsId}/screenshots`, { json: { mode: "url", url: "http://x", container: "../etc" } })).status).toBe(400);

			// W13: a recording, read back through the runner's safe file reads like any other upload.
			if (!canRecord) return;
			const video = await alex.json<{ path: string; seconds: number }>(`/v1/workspaces/${wsId}/recordings`, { json: { mode: "url", url: `http://localhost:${site.port}/`, width: 640, height: 480, seconds: 1 } });
			expect(video.path).toMatch(/^uploads\/recording-.*\.webm$/);
			const clip = await alex.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(video.path)}`);
			expect([clip.status, clip.headers.get("content-type")]).toEqual([200, "video/webm"]);
			expect((await alex.request(`/v1/workspaces/${wsId}/recordings`, { json: { mode: "url", url: "javascript:alert(1)" } })).status).toBe(400);
			expect((await alex.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent("../../etc/passwd")}`)).status).not.toBe(200);

			// This machine has no GPU, so the setting cannot be switched on.
			const gpu = await alex.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { useGpu: true } });
			expect([gpu.status, ((await gpu.json()) as { code: string }).code]).toEqual([409, "no_gpu"]);
		},
		90_000,
	);
});
