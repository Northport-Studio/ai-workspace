import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let admin: TestUser;
let orgId: string;

const inviteToken = (text: string) => text.match(/\/invite\/([A-Za-z0-9_-]+)/)![1]!;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@harbor.dev", "Ora Owner");
	orgId = (await body(await owner.post("/v1/orgs", { name: "Harbor" }))).id;
	await owner.post(`/v1/orgs/${orgId}/invites`, { email: "ada@harbor.dev", role: "admin" });
	const token = inviteToken(t.lastEmail("ada@harbor.dev"));
	admin = await t.signUp("ada@harbor.dev", "Ada Admin");
	expect((await admin.post(`/v1/invites/${token}/accept`)).status).toBe(200);
});
afterAll(() => t.close());

describe("org general (O15)", () => {
	test("only the owner changes the time zone", async () => {
		expect((await admin.patch(`/v1/orgs/${orgId}`, { timeZone: "Europe/Paris" })).status).toBe(403);
		expect((await body(await owner.patch(`/v1/orgs/${orgId}`, { timeZone: "Europe/Paris" }))).timeZone).toBe("Europe/Paris");
	});

	test("the People page lists everyone with their role", async () => {
		const people = await body(await admin.get(`/v1/orgs/${orgId}/people`));
		expect(people.people.map((p: { email: string; role: string }) => [p.email, p.role]).sort()).toEqual([
			["ada@harbor.dev", "admin"],
			["owner@harbor.dev", "owner"],
		]);
	});

	test("transfer hands the org over; the old owner becomes an admin", async () => {
		expect((await admin.post(`/v1/orgs/${orgId}/transfer`, { userId: owner.id })).status).toBe(403);
		expect((await owner.post(`/v1/orgs/${orgId}/transfer`, { userId: admin.id })).status).toBe(200);
		expect((await body(await admin.get(`/v1/orgs/${orgId}`))).role).toBe("owner");
		expect((await body(await owner.get(`/v1/orgs/${orgId}`))).role).toBe("admin");
	});

	test("delete needs the slug typed", async () => {
		const res = await t.request(`/v1/orgs/${orgId}`, { method: "DELETE", cookie: admin.cookie, json: { confirm: "nope" } });
		expect([res.status, (await body(res)).code]).toEqual([400, "confirm_mismatch"]);
		const ok = await t.request(`/v1/orgs/${orgId}`, { method: "DELETE", cookie: admin.cookie, json: { confirm: "Harbor" } });
		expect(ok.status).toBe(200);
		expect((await admin.get(`/v1/orgs/${orgId}`)).status).toBe(404);
	});
});

describe("notification choices (O11)", () => {
	test("a choice round-trips, and unsubscribe turns every optional email off", async () => {
		const before = await body(await owner.get("/v1/me/notification-prefs"));
		expect(before.digest).toBe("off");
		const set = await body(await owner.put("/v1/me/notification-prefs", { set: [{ event: "mentioned", channel: "email", enabled: false }], digest: "weekly" }));
		expect(set.digest).toBe("weekly");
		expect(set.events.find((e: { event: string }) => e.event === "mentioned").email).toBe(false);
		const off = await body(await owner.put("/v1/me/notification-prefs", { unsubscribeAll: true }));
		expect(off.events.every((e: { email: boolean | null }) => e.email !== true)).toBe(true);
	});
});
