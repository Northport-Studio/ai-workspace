/**
 * Integration keys: checked with the service before they are stored, sealed,
 * never returned, and an organization's key reaches its own members only.
 * Mistral is a stand-in on a local port.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const GOOD = "mistral-good-key-1234";
const ORG_KEY = "mistral-org-key-9876";

let t: TestApp;
let mistral: ReturnType<typeof Bun.serve>;
const seen: { auth: string | null; model: string | null; size: number }[] = [];
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;

beforeAll(async () => {
	mistral = Bun.serve({
		port: 0,
		async fetch(req) {
			const auth = req.headers.get("authorization");
			const known = auth === `Bearer ${GOOD}` || auth === `Bearer ${ORG_KEY}`;
			const url = new URL(req.url);
			if (url.pathname === "/v1/models") return known ? Response.json({ data: [] }) : new Response("no", { status: 401 });
			if (url.pathname === "/v1/audio/transcriptions") {
				if (!known) return new Response("no", { status: 401 });
				const form = await req.formData();
				const file = form.get("file") as Blob;
				seen.push({ auth, model: form.get("model") as string, size: file.size });
				return Response.json({ text: ` heard ${file.size} bytes ` });
			}
			return new Response("?", { status: 404 });
		},
	});
	t = await createTestApp({ MISTRAL_API_URL: `http://127.0.0.1:${mistral.port}` });
	owner = await t.signUp("owner@northport.dev");
	orgId = (await body(await owner.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" }));
	member = await t.signUp("member@northport.dev");
	await member.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`);
	outsider = await t.signUp("outsider@elsewhere.dev");
});
afterAll(async () => {
	mistral.stop(true);
	await t.close();
});

const audio = Buffer.from("not really opus").toString("base64");

describe("integrations", () => {
	test("a key Mistral refuses is not stored; a good one is sealed and shown only by its end", async () => {
		expect((await member.put("/v1/me/integrations/mistral", { apiKey: "mistral-wrong-key" })).status).toBe(400);
		expect((await body(await member.get("/v1/me/integrations"))).integrations[0]).toEqual({ provider: "mistral", connected: false, hint: null, connectedAt: null, unreadable: false });

		const connected = await body(await member.put("/v1/me/integrations/mistral", { apiKey: GOOD }));
		expect(connected).toMatchObject({ provider: "mistral", connected: true, hint: "…1234" });
		const listed = JSON.stringify(await body(await member.get("/v1/me/integrations")));
		const rows = JSON.stringify(await t.deps.db.query.secret.findMany());
		for (const text of [listed, rows]) expect(text).not.toContain(GOOD);
	});

	test("dictation uses the person's own key", async () => {
		expect(await body<object>(await member.get("/v1/stt/status"))).toEqual({ available: true, source: "account" });
		expect(await body<object>(await member.post("/v1/stt/transcribe", { audio, mimeType: "audio/webm;codecs=opus" }))).toEqual({ text: "heard 15 bytes" });
		expect(seen.at(-1)).toEqual({ auth: `Bearer ${GOOD}`, model: "voxtral-mini-latest", size: 15 });
		await member.delete("/v1/me/integrations/mistral");
		expect(await body<object>(await member.get("/v1/stt/status"))).toEqual({ available: false, source: null });
		expect((await member.post("/v1/stt/transcribe", { audio })).status).toBe(409);
	});

	test("an organization's key: set by admins, used for its members, out of reach of everyone else", async () => {
		expect((await member.put(`/v1/orgs/${orgId}/integrations/mistral`, { apiKey: ORG_KEY })).status).toBe(403);
		expect((await owner.put(`/v1/orgs/${orgId}/integrations/mistral`, { apiKey: ORG_KEY })).status).toBe(200);
		expect((await body(await member.get(`/v1/orgs/${orgId}/integrations`))).integrations[0]).toMatchObject({ connected: true, hint: "…9876" });

		expect(await body<object>(await member.get(`/v1/stt/status?org=${orgId}`))).toEqual({ available: true, source: "org" });
		expect((await member.post("/v1/stt/transcribe", { audio, org: orgId })).status).toBe(200);
		expect(seen.at(-1)!.auth).toBe(`Bearer ${ORG_KEY}`);
		// Without naming the organization, nobody's key is borrowed.
		expect((await member.post("/v1/stt/transcribe", { audio })).status).toBe(409);
		// Someone outside it cannot use it, nor learn that it exists.
		expect((await outsider.get(`/v1/stt/status?org=${orgId}`)).status).toBe(404);
		expect((await outsider.post("/v1/stt/transcribe", { audio, org: orgId })).status).toBe(404);
		expect((await outsider.get(`/v1/orgs/${orgId}/integrations`)).status).toBe(404);

		expect((await member.delete(`/v1/orgs/${orgId}/integrations/mistral`)).status).toBe(403);
		expect((await owner.delete(`/v1/orgs/${orgId}/integrations/mistral`)).status).toBe(200);
		expect(await body<object>(await member.get(`/v1/stt/status?org=${orgId}`))).toEqual({ available: false, source: null });
	});
});
