/** DM39: the login vault's entries, who may manage them, expiry, retention and which automations use them. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FlowBundle } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { automation, loginVaultEntry, loginVaultUse, notification, object, sealedSecret } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { keyRefusal } from "./api-keys.ts";
import { dropStaleSessions, markLoginExpired, syncLoginUses } from "./logins.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let stranger: TestUser;
let orgId: string;
let ws: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@logins.dev", "Olive Owner");
	stranger = await t.signUp("stranger@logins.dev");
	orgId = await t.createOrg(owner, "Logins");
	member = await t.addMember(owner, orgId, "mia@logins.dev", "Mia Member");
	ws = await t.addWorkspace(orgId, owner, { slug: "logins", name: "Logins" });
});
afterAll(() => t.close());

type Entry = { id: string; state: string; hasSession: boolean; usedBy: string[]; label: string };

describe("login vault", () => {
	let id: string;

	test("an admin adds a login (no session yet: it needs a sign-in); members and strangers cannot see it", async () => {
		const res = await owner.post(`/v1/orgs/${orgId}/vault/logins`, { domain: "App.Example.com", project: ws });
		expect(res.status).toBe(200);
		const entry = (await res.json()) as Entry & { domain: string };
		id = entry.id;
		expect(entry).toMatchObject({ domain: "app.example.com", label: "app.example.com", state: "needs_login", hasSession: false });
		expect(id).toMatch(/^lgn_/);
		expect((await owner.post(`/v1/orgs/${orgId}/vault/logins`, { domain: "app.example.com", project: ws })).status).toBe(409);
		expect((await member.get(`/v1/orgs/${orgId}/vault/logins`)).status).toBe(403);
		expect((await stranger.get(`/v1/orgs/${orgId}/vault/logins`)).status).toBe(404);
		expect((await stranger.delete(`/v1/vault/logins/${id}`)).status).toBe(404);
		const { logins } = (await (await owner.get(`/v1/orgs/${orgId}/vault/logins?project=${ws}`)).json()) as { logins: Entry[] };
		expect(logins.map((l) => l.id)).toEqual([id]);
	});

	test("never with an API key", () => {
		const key = { ownerKind: "user", scopes: ["read", "write", "admin"] } as never;
		expect(keyRefusal(key, true, "GET", `/v1/orgs/${orgId}/vault/logins`)?.code).toBe("key_not_allowed");
		expect(keyRefusal(key, true, "DELETE", `/v1/vault/logins/${id}`)?.code).toBe("key_not_allowed");
	});

	test("an automation whose flow names it is listed as using it; another org's id is not", async () => {
		const db = t.deps.db;
		const [obj] = await db.insert(object).values({ orgId, projectId: ws, kind: "automation", refId: "act_logins" }).returning();
		const spec = FlowBundle.parse({ schema: "yard/flow@1", name: "check", title: "Check", kind: "workflow", triggers: [{ type: "manual" }], steps: [{ id: "open", name: "Open", type: "script", run: "check.sh", logins: [id, "lgn_notours123"] }] });
		await db.insert(automation).values({ objectId: obj!.id, orgId, projectId: ws, slug: "check", trigger: spec.triggers, spec, path: ".yard/automations/check.flow" });
		await syncLoginUses(db, obj!.id);
		expect((await db.select().from(loginVaultUse)).map((u) => u.entryId)).toEqual([id]);
		const { logins } = (await (await owner.get(`/v1/orgs/${orgId}/vault/logins`)).json()) as { logins: Entry[] };
		expect(logins[0]!.usedBy).toEqual([obj!.id]);
	});

	test("an expired session marks the login expired and tells the admins once", async () => {
		const db = t.deps.db;
		await db.update(loginVaultEntry).set({ state: "ok", lastLoginAt: new Date() }).where(eq(loginVaultEntry.id, id));
		expect(await markLoginExpired(t.deps, id)).toBe(true);
		expect(await markLoginExpired(t.deps, id)).toBe(false);
		const [row] = await db.select().from(loginVaultEntry).where(eq(loginVaultEntry.id, id));
		expect(row!.state).toBe("expired");
		const notes = await db.select().from(notification).where(eq(notification.title, "The sign-in to app.example.com has expired"));
		expect(notes.length).toBe(1);
	});

	test("a session past its retention is dropped; the entry stays and asks for a sign-in", async () => {
		const db = t.deps.db;
		const before = await db.select().from(sealedSecret);
		await db.update(loginVaultEntry).set({ state: "ok", lastLoginAt: new Date(Date.now() - 91 * 86_400_000) }).where(eq(loginVaultEntry.id, id));
		expect(await dropStaleSessions(t.deps)).toBe(1);
		const [row] = await db.select().from(loginVaultEntry).where(eq(loginVaultEntry.id, id));
		expect(row!.state).toBe("needs_login");
		// No other sealed row is touched.
		expect((await db.select().from(sealedSecret)).length).toBe(before.length);
		expect(await dropStaleSessions(t.deps)).toBe(0);
	});

	test("re-login stores a new sealed session for an admin and marks it signed in; members and strangers cannot", async () => {
		const body = { sealed: { id: "sec_relogin", sealed: "envelope" }, expiresAt: new Date(Date.now() + 29 * 86_400_000).toISOString() };
		expect((await member.post(`/v1/vault/logins/${id}/session`, body)).status).toBe(403);
		expect((await stranger.post(`/v1/vault/logins/${id}/session`, body)).status).toBe(404);
		const { vaults, sealed } = t.deps;
		const [requireVault, put] = [vaults.requireVault, sealed.put];
		const stored: unknown[] = [];
		vaults.requireVault = (async () => ({ id: "vlt_test" })) as never;
		sealed.put = (async (...args: unknown[]) => void stored.push(args)) as never;
		try {
			const res = await owner.post(`/v1/vault/logins/${id}/session`, body);
			expect(res.status).toBe(200);
			expect(((await res.json()) as Entry).state).toBe("ok");
			expect(stored).toEqual([["org", orgId, `login:${id}`, "vlt_test", body.sealed]]);
		} finally {
			vaults.requireVault = requireVault;
			sealed.put = put;
		}
		expect(keyRefusal({ ownerKind: "user", scopes: ["read", "write", "admin"] } as never, true, "POST", `/v1/vault/logins/${id}/session`)?.code).toBe("key_not_allowed");
	});

	test("an admin removes it", async () => {
		expect((await member.delete(`/v1/vault/logins/${id}`)).status).toBe(403);
		expect((await owner.delete(`/v1/vault/logins/${id}`)).status).toBe(200);
		expect(await t.deps.db.select().from(loginVaultEntry)).toEqual([]);
	});
});
