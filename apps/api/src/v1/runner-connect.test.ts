/**
 * Connecting a runner without a token to copy: the machine starts and polls, a signed-in person confirms in the
 * browser and picks who may use it. The tokens reach the machine once, only organizations the person administers can
 * be chosen, and a denied or answered connection makes nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { runner } from "../db/schema/index.ts";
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
		expect(started.verifyUrl).toContain(`/connect/runner?code=${started.code}`);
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
