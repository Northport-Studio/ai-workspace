/**
 * Luma generations onto a canvas, end to end: a real API and runner, and a stand-in for Luma's agents API on a local
 * port. A reference image goes from the box straight to Luma's presigned upload; the result is downloaded inside the
 * box to `uploads/luma/`, and a placeholder on the canvas becomes the image (or a video's file block). A failure
 * stays on the placeholder.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Block, docIds, readBlocks } from "@yard/shared/canvas";
import type { AgentAccount, AgentLoginState, Chat, IntegrationJob } from "@yard/shared/contract";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const KEY = "luma-good-key-1234";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c90000000049454e44ae426082", "hex");
const MP4 = Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex");

let stack: TestStack;
let luma: ReturnType<typeof Bun.serve>;
let alex: Person;
let wsId: string;
let home: string;
let runner: { runnerId: string; test: TestRunner };

/** What the stand-in saw: uploads by file id, generation bodies, and every request's path and authorization. */
const uploads = new Map<string, Buffer>();
const generations = new Map<string, { body: Record<string, unknown>; polls: number }>();
const requests: { path: string; auth: string | null }[] = [];

beforeAll(async () => {
	luma = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			const base = `http://127.0.0.1:${luma.port}`;
			requests.push({ path: `${req.method} ${url.pathname}`, auth: req.headers.get("authorization") });
			// The presigned addresses carry no key: only Luma's own API does.
			if (url.pathname.startsWith("/put/")) {
				uploads.set(url.pathname.slice(5), Buffer.from(await req.arrayBuffer()));
				return new Response(null, { status: 200 });
			}
			if (url.pathname.startsWith("/out/")) return new Response(url.pathname.endsWith(".mp4") ? MP4 : PNG, { headers: { "content-type": url.pathname.endsWith(".mp4") ? "video/mp4" : "image/png" } });
			if (req.headers.get("authorization") !== `Bearer ${KEY}`) return Response.json({ detail: "Invalid API key" }, { status: 401 });
			if (url.pathname === "/v1/files" && req.method === "GET") return Response.json({ data: [] });
			if (url.pathname === "/v1/files" && req.method === "POST") {
				const id = `file-${uploads.size + 1}`;
				return Response.json({ id, state: "pending", upload: { url: `${base}/put/${id}`, method: "PUT", headers: { "Content-Type": "image/png" } } }, { status: 201 });
			}
			if (/^\/v1\/files\/[^/]+\/complete$/.test(url.pathname)) return Response.json({ id: url.pathname.split("/")[3], state: "ready" });
			if (url.pathname === "/v1/generations" && req.method === "POST") {
				const id = `gen-${generations.size + 1}`;
				generations.set(id, { body: (await req.json()) as Record<string, unknown>, polls: 0 });
				return Response.json({ id, state: "queued", output: [] }, { status: 201 });
			}
			const gen = url.pathname.match(/^\/v1\/generations\/([^/]+)$/)?.[1];
			const found = gen ? generations.get(gen) : undefined;
			if (found) {
				found.polls++;
				if (found.polls < 2) return Response.json({ id: gen, state: "processing" });
				if (String(found.body.prompt).includes("forbidden")) return Response.json({ id: gen, state: "failed", failure_code: "content_moderated", failure_reason: "nope" });
				const video = found.body.type === "video";
				return Response.json({ id: gen, state: "completed", output: [{ type: video ? "video" : "image", url: `${base}/out/${gen}.${video ? "mp4" : "png"}?X-Amz-Expires=3600` }] });
			}
			return new Response("?", { status: 404 });
		},
	});
	stack = await bootStack({ LUMA_API_URL: `http://127.0.0.1:${luma.port}/v1`, YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId, "northport-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Studio", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	home = runner.test.runner.account(wsId).home;
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
});
afterAll(async () => {
	luma.stop(true);
	await stack.stop();
});

const blocks = () => stack.api.deps.rooms.read(docIds.workspace(wsId), runner.runnerId, (doc) => readBlocks(doc));
const start = (json: Record<string, unknown>) => alex.request(`/v1/workspaces/${wsId}/integrations/luma/jobs`, { method: "POST", json });
const finish = (id: string) => stack.api.deps.integrationJobs.wait(wsId, id, 20_000);

async function turn(text: string): Promise<string> {
	const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
	await alex.request(`/v1/chats/${chat.id}/messages`, { json: { text: `@@signedin\n${text}` } });
	await until(async () => {
		const c = await alex.json<Chat>(`/v1/chats/${chat.id}`);
		return c.status !== "running" && c.queue.length === 0 && !c.live;
	}, 40_000, "the turn to end");
	return (await alex.json<Chat>(`/v1/chats/${chat.id}`)).messages.filter((m) => m.role === "agent").at(-1)!.text;
}

describe("Luma as an agent's MCP server", () => {
	test("not connected: the turn has no luma server", async () => {
		expect(await turn("@@mcp")).toContain("MCP tools: none");
	}, 60_000);

	test("connected: luma's tools are listed, and generate_image places an image block on the canvas", async () => {
		await alex.json("/v1/me/integrations/luma", { method: "PUT", json: { apiKey: KEY } });
		const tools = await turn("@@mcp");
		for (const tool of ["generate_image", "edit_image", "generate_video", "job_status"]) expect(tools).toContain(`mcp__luma__${tool}`);

		const before = generations.size;
		const said = await turn('@@mcpcall luma generate_image {"prompt":"a red chair","aspect_ratio":"1:1"}');
		expect(said).toContain('"state": "done"');
		expect(generations.get(`gen-${before + 1}`)!.body).toMatchObject({ type: "image", prompt: "a red chair", aspect_ratio: "1:1" });
		const job = JSON.parse(said.slice(said.indexOf("{"))) as { jobId: string; files: string[]; blockIds: string[] };
		expect(job.files).toEqual([`uploads/luma/${job.jobId}-1.png`]);
		expect((await blocks()).find((b) => b.id === job.blockIds[0])).toMatchObject({ type: "image", source: { provider: "luma", prompt: "a red chair" } });

		// Arguments are checked against the tool's schema before anything starts.
		expect(await turn('@@mcpcall luma generate_image {"prompt":"x","refs":["../secret.png"]}')).toContain("error: ");
		expect(generations.size).toBe(before + 1);
	}, 90_000);
});

describe("Luma onto the canvas", () => {
	test("an image with a reference: uploaded from the box, a placeholder while it runs, the image in its place", async () => {
		mkdirSync(join(home, "uploads"), { recursive: true });
		writeFileSync(join(home, "uploads", "chair.png"), PNG);
		const gen = `gen-${generations.size + 1}`;
		const file = `file-${uploads.size + 1}`;
		const res = await start({ type: "image", prompt: "A red chair, studio light", refs: ["uploads/chair.png"], aspectRatio: "1:1" });
		expect(res.status).toBe(201);
		const job = (await res.json()) as IntegrationJob;
		expect(job).toMatchObject({ provider: "luma", state: "running", error: null });

		// The reference went from the box to the presigned address, byte for byte; Luma was told its file id and who asked.
		expect(uploads.get(file)).toEqual(PNG);
		const sent = generations.get(gen)!.body;
		expect(sent).toMatchObject({ type: "image", model: "uni-1", prompt: "A red chair, studio light", aspect_ratio: "1:1", image_ref: [{ file_id: file }] });
		expect(sent.user_id).toBe(alex.id);
		expect(requests.filter((r) => r.path.startsWith("PUT /put/")).every((r) => r.auth === null)).toBe(true);

		const holder = (await blocks()).find((b) => b.id === job.blockIds[0]) as Extract<Block, { type: "file" }>;
		expect(holder).toMatchObject({ type: "file", uploading: true, file: "", title: "A red chair, studio light", source: { provider: "luma", jobId: job.id } });

		const done = await finish(job.id);
		expect(done.state).toBe("done");
		expect(done.files).toEqual([`uploads/luma/${job.id}-1.png`]);
		expect(readFileSync(join(home, done.files[0]!))).toEqual(PNG);
		const now = await blocks();
		expect(now.some((b) => b.id === holder.id)).toBe(false);
		expect(now.find((b) => b.id === done.blockIds[0])).toMatchObject({ type: "image", file: done.files[0], x: holder.x, y: holder.y, source: { provider: "luma", jobId: job.id, prompt: "A red chair, studio light" } });
		// The job row keeps neither the key nor Luma's links.
		expect(JSON.stringify(done)).not.toContain(KEY);
		expect(JSON.stringify(done)).not.toContain("X-Amz");
	}, 30_000);

	test("a video becomes a file block with its type; a moderated prompt leaves the reason on the placeholder", async () => {
		const gen = `gen-${generations.size + 1}`;
		const video = (await (await start({ type: "video", prompt: "The chair spins", durationS: 5, resolution: "720p" })).json()) as IntegrationJob;
		expect(generations.get(gen)!.body).toMatchObject({ type: "video", model: "ray-3.2", video: { duration: "5s", resolution: "720p" } });
		const played = await finish(video.id);
		expect(played.files).toEqual([`uploads/luma/${video.id}-1.mp4`]);
		expect((await blocks()).find((b) => b.id === played.blockIds[0])).toMatchObject({ type: "file", mime: "video/mp4", file: played.files[0] });

		const refused = (await (await start({ type: "image", prompt: "Something forbidden" })).json()) as IntegrationJob;
		const failed = await finish(refused.id);
		expect(failed).toMatchObject({ state: "failed", error: "Luma declined the prompt or an image (content moderation)." });
		await until(async () => !!(await blocks()).find((b) => b.id === failed.blockIds[0] && b.type === "file" && b.source?.error), 5000, "the reason on the placeholder");
		expect(existsSync(join(home, "uploads", "luma", `${refused.id}-1.png`))).toBe(false);
	}, 40_000);
});
