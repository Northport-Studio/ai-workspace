import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let outsider: TestUser;
let orgId: string;

const inviteToken = (text: string) => text.match(/\/invite\/([A-Za-z0-9_-]+)/)![1]!;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.dev", "Alex Kim");
	outsider = await t.signUp("outsider@elsewhere.dev", "Mallory");
	const org = await body(await owner.post("/v1/orgs", { name: "Northport" }));
	orgId = org.id;
	await outsider.post("/v1/orgs", { name: "Elsewhere" });
});
afterAll(() => t.close());

describe("organizations", () => {
	test("creating an org makes the creator its owner and derives a slug", async () => {
		const org = await body(await owner.get(`/v1/orgs/northport`));
		expect(org).toMatchObject({ id: orgId, slug: "northport", role: "owner", memberCount: 1, retentionDays: 90 });
		const second = await body(await owner.post("/v1/orgs", { name: "Northport" }));
		expect(second.slug).toBe("northport-2");
		expect((await owner.post("/v1/orgs", { name: "X", slug: "northport" })).status).toBe(409);
		expect((await owner.post("/v1/orgs", { name: "X", slug: "settings" })).status).toBe(409);
	});

	test("another org's data looks like it does not exist", async () => {
		for (const path of [`/v1/orgs/${orgId}`, `/v1/orgs/northport`, `/v1/orgs/${orgId}/members`, `/v1/orgs/${orgId}/invites`]) {
			const res = await outsider.get(path);
			expect(res.status).toBe(404);
			expect((await body(res)).code).toBe("org_not_found");
		}
		expect((await outsider.patch(`/v1/orgs/${orgId}`, { name: "Hijacked" })).status).toBe(404);
		expect((await outsider.post(`/v1/orgs/${orgId}/invites`, { role: "member" })).status).toBe(404);
		expect((await outsider.delete(`/v1/orgs/${orgId}`)).status).toBe(404);
		const mine = await body(await outsider.get("/v1/orgs"));
		expect(mine.orgs.map((o: { name: string }) => o.name)).toEqual(["Elsewhere"]);
	});

	test("anonymous requests are refused", async () => {
		expect((await t.request("/v1/orgs")).status).toBe(401);
		expect((await t.request(`/v1/orgs/${orgId}`)).status).toBe(401);
	});
});

describe("invites and roles", () => {
	test("an email invite can only be accepted by that address, once", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { email: "Hannah@Northport.dev", role: "member" }));
		expect(created.invite.email).toBe("hannah@northport.dev");
		const token = inviteToken(t.lastEmail("hannah@northport.dev"));
		expect(created.url).toEndWith(`/invite/${token}`);

		// The token is not stored anywhere in the clear.
		const stored = await t.deps.db.query.orgInvite.findMany();
		expect(stored.some((r) => r.tokenHash === token)).toBe(false);

		const preview = await body(await t.request(`/v1/invites/${token}`));
		expect(preview).toMatchObject({ orgName: "Northport", role: "member", invitedBy: "Alex Kim" });

		const wrongPerson = await outsider.post(`/v1/invites/${token}/accept`);
		expect(wrongPerson.status).toBe(403);
		expect((await body(wrongPerson)).code).toBe("invite_email_mismatch");

		const hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
		expect((await hannah.post(`/v1/invites/${token}/accept`)).status).toBe(200);
		expect((await body(await hannah.get(`/v1/orgs/${orgId}`))).role).toBe("member");

		// Used up: a second person cannot reuse it, and it no longer previews.
		expect((await t.request(`/v1/invites/${token}`)).status).toBe(404);
	});

	test("a link invite respects its use limit and can be revoked", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member", maxUses: 1 }));
		const token = inviteToken(created.url);
		const sam = await t.signUp("sam@northport.dev", "Sam Ortiz");
		expect((await sam.post(`/v1/invites/${token}/accept`)).status).toBe(200);
		const late = await t.signUp("late@northport.dev");
		expect((await late.post(`/v1/invites/${token}/accept`)).status).toBe(404);

		const open = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" }));
		expect((await owner.delete(`/v1/orgs/${orgId}/invites/${open.invite.id}`)).status).toBe(200);
		expect((await late.post(`/v1/invites/${inviteToken(open.url)}/accept`)).status).toBe(404);
	});

	test("invite links have one slash before /invite when the web URL ends in one", async () => {
		const slashed = await createTestApp({ PUBLIC_WEB_URL: "https://yard.example/" });
		try {
			const alex = await slashed.signUp("alex@northport.dev", "Alex Kim");
			const org = await body(await alex.post("/v1/orgs", { name: "Northport" }));
			const created = await body(await alex.post(`/v1/orgs/${org.id}/invites`, { email: "noor@northport.dev", role: "member" }));
			expect(created.url).toStartWith("https://yard.example/invite/");
			expect(slashed.lastEmail("noor@northport.dev")).not.toContain("//invite");
		} finally {
			await slashed.close();
		}
	});

	test("members cannot invite, change roles or remove people", async () => {
		const members = (await body(await owner.get(`/v1/orgs/${orgId}/members`))).members as { userId: string; email: string; role: string }[];
		const hannahId = members.find((m) => m.email === "hannah@northport.dev")!.userId;
		const samId = members.find((m) => m.email === "sam@northport.dev")!.userId;
		const signIn = await t.request("/v1/auth/signin", { method: "POST", json: { email: "hannah@northport.dev", password: "correct horse battery" } });
		const cookie = signIn.headers.get("set-cookie")!.split(";")[0]!;

		expect((await t.request(`/v1/orgs/${orgId}/invites`, { method: "POST", cookie, json: { role: "member" } })).status).toBe(403);
		expect((await t.request(`/v1/orgs/${orgId}/members/${samId}`, { method: "PATCH", cookie, json: { role: "admin" } })).status).toBe(403);
		expect((await t.request(`/v1/orgs/${orgId}/members/${samId}`, { method: "DELETE", cookie })).status).toBe(403);
		expect((await t.request(`/v1/orgs/${orgId}`, { method: "PATCH", cookie, json: { name: "Renamed" } })).status).toBe(403);

		// An admin cannot grant ownership or remove the owner; the last owner cannot step down.
		expect((await owner.patch(`/v1/orgs/${orgId}/members/${hannahId}`, { role: "admin" })).status).toBe(200);
		expect((await t.request(`/v1/orgs/${orgId}/members/${samId}`, { method: "PATCH", cookie, json: { role: "owner" } })).status).toBe(403);
		expect((await t.request(`/v1/orgs/${orgId}/members/${owner.id}`, { method: "DELETE", cookie })).status).toBe(403);
		expect((await owner.patch(`/v1/orgs/${orgId}/members/${owner.id}`, { role: "member" })).status).toBe(409);
		expect((await owner.delete(`/v1/orgs/${orgId}/members/${owner.id}`)).status).toBe(409);

		// A member can leave on their own.
		const sam = await t.request("/v1/auth/signin", { method: "POST", json: { email: "sam@northport.dev", password: "correct horse battery" } });
		const samCookie = sam.headers.get("set-cookie")!.split(";")[0]!;
		expect((await t.request(`/v1/orgs/${orgId}/members/${samId}`, { method: "DELETE", cookie: samCookie })).status).toBe(200);
		expect((await t.request(`/v1/orgs/${orgId}`, { cookie: samCookie })).status).toBe(404);
	});

	test("an organization can limit who joins to addresses at its own domains", async () => {
		const set = await body(await owner.patch(`/v1/orgs/${orgId}`, { allowedEmailDomains: ["@Northport.dev", "studio.northport.dev"] }));
		expect(set.allowedEmailDomains).toEqual(["northport.dev", "studio.northport.dev"]);
		expect((await owner.patch(`/v1/orgs/${orgId}`, { allowedEmailDomains: ["not a domain"] })).status).toBe(400);
		// An invite to another domain is refused when it is made…
		const refused = await owner.post(`/v1/orgs/${orgId}/invites`, { email: "someone@gmail.com", role: "member" });
		expect([refused.status, (await body(refused)).code]).toEqual([403, "domain_not_allowed"]);
		// …and an open link only lets in addresses at those domains.
		const link = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" }));
		const stranger = await t.signUp("stranger@gmail.com", "Stranger");
		const denied = await stranger.post(`/v1/invites/${inviteToken(link.url)}/accept`);
		expect([denied.status, (await body(denied)).code]).toEqual([403, "domain_not_allowed"]);
		const colleague = await t.signUp("sam@studio.northport.dev", "Sam");
		expect((await colleague.post(`/v1/invites/${inviteToken(link.url)}/accept`)).status).toBe(200);
		await owner.patch(`/v1/orgs/${orgId}`, { allowedEmailDomains: [] });
	});

	test("feedback is kept for instance admins, and pointers into a workspace are only kept when the sender can see it", async () => {
		const sent = await body(await outsider.post("/v1/feedback", { kind: "feature", title: "Video generation", body: "Short clips from a prompt", workspaceId: "ws_not_mine" }));
		expect(sent.id).toStartWith("fbk_");
		const [row] = await t.deps.db.query.feedback.findMany();
		expect(row).toMatchObject({ title: "Video generation", workspaceId: null, userId: expect.any(String) });
		expect((await owner.get("/v1/admin/feedback")).status).toBe(403);
	});

	test("org settings accept only the offered retention periods", async () => {
		expect((await owner.patch(`/v1/orgs/${orgId}`, { retentionDays: 365, historyRemote: "github.com/northport/yard-history" })).status).toBe(200);
		expect((await body(await owner.get(`/v1/orgs/${orgId}`))).retentionDays).toBe(365);
		expect((await owner.patch(`/v1/orgs/${orgId}`, { retentionDays: 5 })).status).toBe(400);
	});
});
