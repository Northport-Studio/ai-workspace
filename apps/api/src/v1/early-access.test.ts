/**
 * Early access: with `signup.requiresApproval` on, a new account reaches only itself (`pending_approval`) until an
 * instance admin lets it in, or it accepts an organization invite. Off, signup is open as before.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { auditEvent, user } from "../db/schema/index.ts";
import { loadEnv } from "../env.ts";
import { createTestApp, body, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
afterEach(() => t?.close());

/** The first person claims the instance with the console code, as the operator would. */
async function claimAdmin(who: TestUser): Promise<void> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		expect((await who.post("/v1/admin/claim/request")).status).toBe(200);
		const code = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
		expect((await who.post("/v1/admin/claim", { code })).status).toBe(200);
	} finally {
		log.mockRestore();
	}
}

const codeOf = async (res: Response) => ((await res.json()) as { code: string }).code;

describe("early access", () => {
	test("is on by default in production and off in development, unless SIGNUP_REQUIRES_APPROVAL says otherwise", () => {
		const prod = { NODE_ENV: "production", DATABASE_URL: "postgres://localhost/yard" };
		expect(loadEnv(prod).SIGNUP_REQUIRES_APPROVAL).toBe(true);
		expect(loadEnv({ ...prod, SIGNUP_REQUIRES_APPROVAL: "0" }).SIGNUP_REQUIRES_APPROVAL).toBe(false);
		expect(loadEnv({ NODE_ENV: "development" }).SIGNUP_REQUIRES_APPROVAL).toBe(false);
		expect(loadEnv({ NODE_ENV: "test", SIGNUP_REQUIRES_APPROVAL: "1" }).SIGNUP_REQUIRES_APPROVAL).toBe(true);
	});

	test("a new account is held back with pending_approval until an admin approves it; approval is audited, mailed and takes effect at once", async () => {
		t = await createTestApp({ SIGNUP_REQUIRES_APPROVAL: "1" });
		// The sign-up form asks for early access.
		expect(await body(await t.app.request("/v1/auth/providers"))).toMatchObject({ earlyAccess: true });
		const alex = await t.signUp("alex@northport.dev");
		// The first person can still claim a fresh instance, and an admin is always in.
		await claimAdmin(alex);
		expect((await alex.post("/v1/orgs", { name: "Northport" })).status).toBe(200);

		const sam = await t.signUp("sam@elsewhere.dev");
		expect((await body(await sam.get("/v1/auth/me"))).user).toMatchObject({ emailVerified: true, pendingApproval: true });
		// Their own account works; nothing else does.
		expect((await sam.patch("/v1/auth/me", { name: "Sam" })).status).toBe(200);
		expect((await sam.get("/v1/auth/passkeys")).status).toBe(200);
		for (const res of [await sam.post("/v1/orgs", { name: "Elsewhere" }), await sam.get("/v1/orgs/northport"), await sam.get("/v1/me/api-keys"), await sam.get("/v1/me/runners"), await sam.post("/v1/cli/login/ABCD-EFGH/approve")]) {
			expect(res.status).toBe(403);
			expect(await codeOf(res)).toBe("pending_approval");
		}

		const waiting = await body(await alex.get("/v1/admin/users?status=waiting"));
		expect(waiting.users.map((u: { email: string }) => u.email)).toEqual(["sam@elsewhere.dev"]);
		expect(waiting.users[0]).toMatchObject({ approved: false });
		// Only an instance admin approves.
		expect((await sam.patch(`/v1/admin/users/${sam.id}`, { approved: true })).status).toBe(403);

		const approved = await alex.patch(`/v1/admin/users/${sam.id}`, { approved: true });
		expect(approved.status).toBe(200);
		expect(await body(approved)).toMatchObject({ approved: true });
		const [entry] = await t.deps.db.select().from(auditEvent).where(eq(auditEvent.action, "user.updated"));
		expect(entry).toMatchObject({ actorId: alex.id, targetId: sam.id, payload: { approved: true } });
		expect(t.deps.mailer.list("sam@elsewhere.dev").at(-1)?.subject).toContain("You're in");
		expect((await body(await alex.get("/v1/admin/users?status=waiting"))).users).toEqual([]);

		// Same session, no new sign-in.
		expect((await body(await sam.get("/v1/auth/me"))).user.pendingApproval).toBe(false);
		expect((await sam.post("/v1/orgs", { name: "Elsewhere" })).status).toBe(200);
	});

	test("an API key of a waiting account gets nowhere either", async () => {
		t = await createTestApp({ SIGNUP_REQUIRES_APPROVAL: "1" });
		const sam = await t.signUp("sam@elsewhere.dev");
		// Keys cannot be made while waiting, so give the account one directly, as if it was made before.
		await t.deps.db.update(user).set({ approvedAt: new Date() }).where(eq(user.id, sam.id));
		const { secret } = await body(await sam.post("/v1/me/api-keys", { name: "ci", scopes: ["read"] }));
		await t.deps.db.update(user).set({ approvedAt: null }).where(eq(user.id, sam.id));
		const res = await t.request("/v1/orgs", { headers: { authorization: `Bearer ${secret}` }, origin: null });
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("pending_approval");
	});

	test("accepting an organization invite lets the account in", async () => {
		t = await createTestApp({ SIGNUP_REQUIRES_APPROVAL: "1" });
		const alex = await t.signUp("alex@northport.dev");
		await claimAdmin(alex);
		const org = await body(await alex.post("/v1/orgs", { name: "Northport" }));
		await alex.post(`/v1/orgs/${org.id}/invites`, { email: "hannah@northport.dev", role: "member" });
		const token = t.lastEmail("hannah@northport.dev").match(/\/invite\/([A-Za-z0-9_-]+)/)![1]!;

		const hannah = await t.signUp("hannah@northport.dev");
		expect((await body(await hannah.get("/v1/auth/me"))).user.pendingApproval).toBe(true);
		expect((await hannah.post(`/v1/invites/${token}/accept`)).status).toBe(200);
		expect((await body(await hannah.get("/v1/auth/me"))).user.pendingApproval).toBe(false);
		expect((await hannah.get("/v1/orgs/northport")).status).toBe(200);
	});

	test("with the setting off, signup is open as before; an admin turns it on and off on /admin/system", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		expect((await body(await alex.get("/v1/auth/me"))).user.pendingApproval).toBe(false);
		expect((await alex.post("/v1/orgs", { name: "Northport" })).status).toBe(200);
		await claimAdmin(alex);
		expect(await body(await alex.get("/v1/admin/system"))).toMatchObject({ signupRequiresApproval: false });

		expect((await alex.put("/v1/admin/settings/signup", { requiresApproval: true })).status).toBe(200);
		expect(await body(await alex.get("/v1/admin/system"))).toMatchObject({ signupRequiresApproval: true });
		const sam = await t.signUp("sam@elsewhere.dev");
		expect(await codeOf(await sam.post("/v1/orgs", { name: "Elsewhere" }))).toBe("pending_approval");
		// Only admins change it.
		expect((await sam.put("/v1/admin/settings/signup", { requiresApproval: false })).status).toBe(403);

		// The stored setting wins over the environment's default.
		expect((await alex.put("/v1/admin/settings/signup", { requiresApproval: false })).status).toBe(200);
		expect(await body(await t.app.request("/v1/auth/providers"))).toMatchObject({ earlyAccess: false });
		const kim = await t.signUp("kim@elsewhere.dev");
		expect((await kim.post("/v1/orgs", { name: "Kim" })).status).toBe(200);
	});

	test("the migration approves everyone who already has an account", async () => {
		t = await createTestApp();
		const migration = readdirSync(join(import.meta.dir, "../../drizzle")).find((f) => readFileSync(join(import.meta.dir, "../../drizzle", f), "utf8").includes('ADD COLUMN "approved_at"'))!;
		const backfill = readFileSync(join(import.meta.dir, "../../drizzle", migration), "utf8")
			.split("--> statement-breakpoint")
			.find((s) => s.includes("UPDATE"))!;
		const alex = await t.signUp("alex@northport.dev");
		// As the row was before the column existed.
		await t.deps.db.update(user).set({ approvedAt: null }).where(eq(user.id, alex.id));
		expect(await codeOf(await alex.post("/v1/orgs", { name: "Northport" }))).toBe("pending_approval");
		await t.deps.db.execute(sql.raw(backfill));
		const [row] = await t.deps.db.select().from(user).where(eq(user.id, alex.id));
		expect(row!.approvedAt?.getTime()).toBe(row!.createdAt.getTime());
		expect((await alex.post("/v1/orgs", { name: "Northport" })).status).toBe(200);
	});
});
