/**
 * Luma: a key is checked with `GET /v1/files` before it is stored, and the job route refuses whoever must be
 * refused before it looks at a runner. Luma is a stand-in on a local port; the job's way onto a canvas is in the
 * runner's full-stack test (apps/runner/src/integrations.test.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { workspace, workspaceMember } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const GOOD = "luma-good-key-1234";
const BROKE = "luma-broke-key-5678";

let t: TestApp;
let luma: ReturnType<typeof Bun.serve>;
const seen: string[] = [];
let owner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;
let otherWsId: string;

beforeAll(async () => {
	luma = Bun.serve({
		port: 0,
		fetch(req) {
			const url = new URL(req.url);
			seen.push(`${req.method} ${url.pathname}`);
			const auth = req.headers.get("authorization");
			if (url.pathname === "/v1/files" && req.method === "GET") {
				if (auth === `Bearer ${GOOD}`) return Response.json({ data: [], next_cursor: null });
				if (auth === `Bearer ${BROKE}`) return Response.json({ detail: "Insufficient balance. Please add funds to continue." }, { status: 402 });
				return Response.json({ detail: "Invalid API key" }, { status: 401 });
			}
			return new Response("?", { status: 404 });
		},
	});
	t = await createTestApp({ LUMA_API_URL: `http://127.0.0.1:${luma.port}/v1` });
	owner = await t.signUp("owner@northport.dev");
	const orgId = (await body(await owner.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" }));
	viewer = await t.signUp("viewer@northport.dev");
	await viewer.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`);
	outsider = await t.signUp("outsider@elsewhere.dev");
	const otherOrg = (await body(await outsider.post("/v1/orgs", { name: "Elsewhere" }))).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "studio", name: "Studio", status: "ready", createdBy: owner.id }).returning();
	await t.deps.db.insert(workspaceMember).values({ workspaceId: ws!.id, userId: viewer.id, role: "viewer" });
	const [other] = await t.deps.db.insert(workspace).values({ orgId: otherOrg, slug: "secret", name: "Secret", status: "ready", createdBy: outsider.id }).returning();
	wsId = ws!.id;
	otherWsId = other!.id;
});
afterAll(async () => {
	luma.stop(true);
	await t.close();
});

const job = { type: "image", prompt: "A red chair" };

describe("Luma", () => {
	test("a key Luma refuses is not stored, and its words are shown; a key with no balance is kept with a warning", async () => {
		const refused = await owner.put("/v1/me/integrations/luma", { apiKey: "luma-wrong-key" });
		expect(refused.status).toBe(400);
		expect((await body(refused)).error).toContain("Invalid API key");
		expect(seen.at(-1)).toBe("GET /v1/files");
		expect((await body(await owner.get("/v1/me/integrations"))).integrations.find((i: { provider: string }) => i.provider === "luma")).toMatchObject({ connected: false });

		const broke = await body(await owner.put("/v1/me/integrations/luma", { apiKey: BROKE }));
		expect(broke).toMatchObject({ provider: "luma", connected: true, hint: "…5678" });
		expect(broke.warning).toContain("no balance");
		await owner.delete("/v1/me/integrations/luma");
	});

	test("the job route: 409 without a key, 404 across organizations, 403 for a viewer, never with an API key", async () => {
		const missing = await owner.post(`/v1/workspaces/${wsId}/integrations/luma/jobs`, job);
		expect([missing.status, (await body(missing)).code]).toEqual([409, "integration_missing"]);
		expect((await outsider.post(`/v1/workspaces/${wsId}/integrations/luma/jobs`, job)).status).toBe(404);
		expect((await owner.post(`/v1/workspaces/${otherWsId}/integrations/luma/jobs`, job)).status).toBe(404);
		expect((await viewer.post(`/v1/workspaces/${wsId}/integrations/luma/jobs`, job)).status).toBe(403);
		// A service without jobs has no such route.
		expect((await owner.post(`/v1/workspaces/${wsId}/integrations/mistral/jobs`, job)).status).toBe(404);

		const { secret } = await body(await owner.post("/v1/me/api-keys", { name: "script", scopes: ["read", "write"] }));
		for (const [method, path] of [
			["POST", `/v1/workspaces/${wsId}/integrations/luma/jobs`],
			["GET", `/v1/workspaces/${wsId}/integration-jobs`],
		] as const) {
			const res = await t.request(path, { method, json: method === "POST" ? job : undefined, origin: null, headers: { authorization: `Bearer ${secret}` } });
			expect([path, res.status, (await body(res)).code]).toEqual([path, 403, "key_not_allowed"]);
		}

		// With a key, the gate is passed: the runner is what is missing now.
		expect((await owner.put("/v1/me/integrations/luma", { apiKey: GOOD })).status).toBe(200);
		const offline = await owner.post(`/v1/workspaces/${wsId}/integrations/luma/jobs`, job);
		expect([offline.status, (await body(offline)).code]).toEqual([409, "workspace_not_ready"]);
		expect((await owner.post(`/v1/workspaces/${wsId}/integrations/luma/jobs`, { ...job, refs: ["../etc/passwd"] })).status).toBe(400);
		expect((await body(await viewer.get(`/v1/workspaces/${wsId}/integration-jobs`))).jobs).toEqual([]);
	});
});
