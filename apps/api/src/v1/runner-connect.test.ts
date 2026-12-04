/**
 * Connecting a runner without a token to copy: the machine starts and polls, a signed-in person confirms in the
 * browser and picks who may use it. The tokens reach the machine once, only organizations the person administers can
 * be chosen, and a denied or answered connection makes nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { apiKey, runner, workspace, workspaceRunner } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let orgId: string;
let otherOrgId: string;

const machine = { hostname: "ALEX-PC", os: "win32", arch: "x64", mode: "docker", cpus: 8, memBytes: 16e9, version: "0.56.0" };

const startConnect = async (purpose: "setup" | "add" = "setup") => {
	const res = await t.request("/v1/runners/connect/start", { method: "POST", json: { machine, purpose }, origin: null });
	expect(res.status).toBe(200);
	return (await res.json()) as { code: string; deviceToken: string; verifyUrl: string };
};
const pollConnect = async (deviceToken: string) => (await (await t.request("/v1/runners/connect/poll", { method: "POST", json: { deviceToken }, origin: null })).json()) as { status: string; registrations?: { runnerId: string; scope: string; orgId: string | null; orgName: string | null; name: string; token: string }[] };

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.dev", "Owner");
	orgId = ((await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await owner.post(`/v1/orgs/${orgId}/invites`, { email: "member@northport.dev", role: "member" })).json()) as { url: string };
	member = await t.signUp("member@northport.dev", "Member");
	await member.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	otherOrgId = ((await (await member.post("/v1/orgs", { name: "Side projects" })).json()) as { id: string }).id;
});
afterAll(() => t.close());

describe("connecting a runner", () => {
	test("the person sees the machine and their organizations, confirms; the machine gets one setup token per runner, once", async () => {
		const started = await startConnect();
		expect(started.verifyUrl).toContain(`/connect?code=${started.code}`);
		expect((await pollConnect(started.deviceToken)).status).toBe("pending");

		const shown = (await (await owner.get(`/v1/runners/connect/${started.code.toLowerCase()}`)).json()) as { status: string; machine: { hostname: string }; orgs: { id: string; canShare: boolean }[] };
		expect(shown).toMatchObject({ status: "pending", machine: { hostname: "ALEX-PC" } });
		expect(shown.orgs).toEqual([expect.objectContaining({ id: orgId, canShare: true })]);

		expect((await owner.post(`/v1/runners/connect/${started.code}/approve`, { personal: true, orgIds: [orgId] })).status).toBe(200);
		const answer = await pollConnect(started.deviceToken);
		expect(answer.status).toBe("approved");
		expect(answer.registrations!.map((r) => [r.scope, r.orgId, r.name])).toEqual([["personal", null, "ALEX-PC"], ["org", orgId, "ALEX-PC"]]);
		for (const r of answer.registrations!) expect(r.token).toMatch(/^yrs_/);

		const rows = await t.deps.db.select().from(runner).where(eq(runner.id, answer.registrations![0]!.runnerId));
		expect(rows[0]).toMatchObject({ scope: "personal", ownerId: owner.id });
		// Once: a second poll gets nothing.
		expect(await pollConnect(started.deviceToken)).toEqual({ status: "expired" });
		// Answered: approving again is refused.
		expect((await owner.post(`/v1/runners/connect/${started.code}/approve`, { personal: true })).status).toBe(409);
	});

	test("a member cannot make the machine an organization's runner, only their own; a second machine gets a free name", async () => {
		const started = await startConnect();
		const refused = await member.post(`/v1/runners/connect/${started.code}/approve`, { personal: false, orgIds: [orgId] });
		expect(refused.status).toBe(403);
		const elsewhere = await owner.post(`/v1/runners/connect/${started.code}/approve`, { personal: false, orgIds: [otherOrgId] });
		expect(elsewhere.status).toBe(404);
		expect((await member.post(`/v1/runners/connect/${started.code}/approve`, { personal: true, orgIds: [otherOrgId] })).status).toBe(200);
		const answer = await pollConnect(started.deviceToken);
		expect(answer.registrations!.map((r) => [r.scope, r.orgName])).toEqual([["personal", null], ["org", "Side projects"]]);

		const again = await startConnect();
		await owner.post(`/v1/runners/connect/${again.code}/approve`, { personal: true });
		expect((await pollConnect(again.deviceToken)).registrations![0]!.name).toBe("ALEX-PC (2)");
	});

	test("adding organizations to a machine makes no personal runner; a denied connection makes nothing", async () => {
		const add = await startConnect("add");
		await owner.post(`/v1/runners/connect/${add.code}/approve`, { personal: true, orgIds: [orgId] });
		expect((await pollConnect(add.deviceToken)).registrations!.map((r) => r.scope)).toEqual(["org"]);

		const before = (await t.deps.db.select().from(runner)).length;
		const denied = await startConnect();
		expect((await owner.post(`/v1/runners/connect/${denied.code}/deny`, {})).status).toBe(200);
		expect(await pollConnect(denied.deviceToken)).toEqual({ status: "denied" });
		expect((await t.deps.db.select().from(runner)).length).toBe(before);
	});
});

describe("yard connect: one code for the CLI and, if chosen, a runner", () => {
	const start = async () => {
		const res = await t.request("/v1/connect/start", { method: "POST", json: { machine, purpose: "connect" }, origin: null });
		expect(res.status).toBe(200);
		return (await res.json()) as { code: string; deviceToken: string; verifyUrl: string };
	};
	const poll = async (deviceToken: string) =>
		(await (await t.request("/v1/connect/poll", { method: "POST", json: { deviceToken }, origin: null })).json()) as { status: string; key?: string; keyId?: string; registrations?: { runnerId: string; scope: string }[] };

	test("the CLI only: a key for the person and no runner", async () => {
		const before = (await t.deps.db.select().from(runner)).length;
		const started = await start();
		expect(started.verifyUrl).toContain(`/connect?code=${started.code}`);
		expect((await member.post(`/v1/connect/${started.code}/approve`, { runner: false })).status).toBe(200);
		const answer = await poll(started.deviceToken);
		expect(answer.status).toBe("approved");
		expect(answer.key).toMatch(/^yard_/);
		expect(answer.registrations).toEqual([]);
		const [key] = await t.deps.db.select().from(apiKey).where(eq(apiKey.id, answer.keyId!));
		expect(key).toMatchObject({ userId: member.id, name: "yard on ALEX-PC" });
		expect((await t.deps.db.select().from(runner)).length).toBe(before);
		// Picked up once.
		expect((await poll(started.deviceToken)).key).toBeUndefined();
	});

	test("as the organization's runner, allowed in a workspace the person picked; the page lists what they may choose", async () => {
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: owner.id }).returning();
		const started = await start();
		const shown = (await (await owner.get(`/v1/connect/${started.code}`)).json()) as { purpose: string; workspaces: { id: string }[]; server: string };
		expect(shown.purpose).toBe("connect");
		expect(shown.workspaces.map((w) => w.id)).toContain(ws!.id);
		expect(shown.server).toBeTruthy();
		expect((await owner.post(`/v1/connect/${started.code}/approve`, { runner: true, personal: false, orgIds: [orgId], workspaceIds: [ws!.id] })).status).toBe(200);
		const answer = await poll(started.deviceToken);
		expect(answer.key).toMatch(/^yard_/);
		expect(answer.registrations!.map((r) => r.scope)).toEqual(["org"]);
		const allowed = await t.deps.db.select().from(workspaceRunner).where(eq(workspaceRunner.workspaceId, ws!.id));
		expect(allowed).toMatchObject([{ runnerId: answer.registrations![0]!.runnerId, source: "connect", containerId: null }]);
	});

	test("a workspace the person cannot see is answered as not found, and nothing is made", async () => {
		const [ws] = await t.deps.db.insert(workspace).values({ orgId: otherOrgId, slug: "side", name: "Side", status: "ready", createdBy: member.id }).returning();
		const before = (await t.deps.db.select().from(runner)).length;
		const started = await start();
		expect((await owner.post(`/v1/connect/${started.code}/approve`, { runner: true, personal: true, workspaceIds: [ws!.id] })).status).toBe(404);
		expect((await t.deps.db.select().from(runner)).length).toBe(before);
	});
});
