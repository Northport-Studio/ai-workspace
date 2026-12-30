/**
 * API keys reach the API without a browser session, so they must never reach
 * further than their owner, their scopes and their organization allow, and
 * a revoked, expired or replaced secret must stop working.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { apiKey } from "../db/schema/index.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let admin: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrgId: string;
let wsId: string;
let otherWsId: string;

/** A call as a script would make it: the key and no cookie, no browser origin. */
const withKey = (key: string, path: string, init: { method?: string; json?: unknown } = {}) =>
	t.request(path, { method: init.method ?? "GET", json: init.json, origin: null, headers: { authorization: `Bearer ${key}` } });
/** What reading the org with a key gets. */
const readOrg = async (key: string) => (await withKey(key, `/v1/orgs/${orgId}`)).status;

const createKey = async (who: TestUser, path: string, payload: Record<string, unknown>) => {
	const res = await who.post(path, payload);
	expect(res.status).toBe(200);
	return json<{ key: { id: string; prefix: string }; secret: string }>(res);
};
const personalKey = (name: string, extra: Record<string, unknown> = {}) => createKey(owner, "/v1/me/api-keys", { name, scopes: ["read"], ...extra });

/** The CLI's device sign-in, as the terminal runs it. */
const cliStart = (payload: Record<string, unknown>) =>
	json<{ code: string; deviceToken: string; verifyUrl: string }>(t.request("/v1/cli/login/start", { method: "POST", origin: null, json: payload }));
const cliPoll = (deviceToken: string) =>
	json<{ status: string; key?: string }>(t.request("/v1/cli/login/poll", { method: "POST", origin: null, json: { deviceToken } }));

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.dev", "Owner");
	orgId = await t.createOrg(owner, "Northport");
	admin = await t.addMember(owner, orgId, "admin@northport.dev", "Admin", "admin");
	outsider = await t.signUp("outsider@elsewhere.dev");
	otherOrgId = await t.createOrg(outsider, "Elsewhere");
	wsId = await t.addWorkspace(orgId, owner);
	otherWsId = await t.addWorkspace(otherOrgId, outsider, { slug: "secret", name: "Secret" });
});
afterAll(() => t.close());

describe("API keys", () => {
	test("a personal read key reads, cannot write, and cannot manage keys or sign-ins", async () => {
		const { key, secret } = await personalKey("reporting");
		expect(secret).toMatch(/^yard_pk_[0-9a-f]{72}$/);
		expect(secret.startsWith(key.prefix)).toBe(true);

		expect((await withKey(secret, `/v1/orgs/${orgId}/workspaces`)).status).toBe(200);
		expect((await withKey(secret, "/v1/auth/me")).status).toBe(200);
		const write = await withKey(secret, `/v1/orgs/${orgId}`, { method: "PATCH", json: { name: "Renamed" } });
		expect([write.status, (await json(write)).code]).toEqual([403, "key_scope"]);
		for (const [method, path] of [["GET", "/v1/me/api-keys"], ["POST", "/v1/me/api-keys"], ["PUT", "/v1/auth/password"], ["GET", "/v1/auth/passkeys"], ["POST", `/v1/cli/login/ABCD-EFGH/approve`]] as const) {
			const res = await withKey(secret, path, { method, json: method === "GET" ? undefined : { name: "x", scopes: ["read"] } });
			expect([path, res.status, (await json(res)).code]).toEqual([path, 403, "key_not_allowed"]);
		}
		// Only a hash is stored.
		const [row] = await t.deps.db.select().from(apiKey).where(eq(apiKey.id, key.id));
		expect(row!.tokenHash).not.toContain(secret.slice(8, 40));
		expect(row!.lastUsedAt).not.toBeNull();
	});

	test("a key cannot change who belongs, storage credentials, people as an admin, or delete an org, nor reach another org", async () => {
		const { secret } = await personalKey("full", { scopes: ["read", "write", "runners"] });
		const refused = async (method: string, path: string, payload?: unknown) => {
			const res = await withKey(secret, path, { method, json: payload });
			return [path, res.status, (await json(res)).code];
		};
		for (const [method, path, payload] of [
			["POST", `/v1/orgs/${orgId}/invites`, { role: "admin" }],
			["PATCH", `/v1/orgs/${orgId}/members/${admin.id}`, { role: "owner" }],
			["DELETE", `/v1/orgs/${orgId}/members/${admin.id}`],
			["POST", "/v1/invites/whatever/accept", {}],
			["PUT", `/v1/workspaces/${wsId}/share/members/${admin.id}`, { role: "owner" }],
			["PUT", `/v1/orgs/${orgId}/storage`, { kind: "managed" }],
			["POST", `/v1/orgs/${orgId}/storage/buckets`, { name: "x", provider: "r2", bucket: "xxx", accessKeyId: "a", secretAccessKey: "b" }],
			["DELETE", `/v1/orgs/${orgId}`],
			// Who holds the org vault (decision 22).
			["POST", `/v1/orgs/${orgId}/vault`, {}],
			["POST", `/v1/orgs/${orgId}/vault/grants/rnr_whatever`, {}],
			["DELETE", `/v1/orgs/${orgId}/vault/grants/rnr_whatever`],
			["POST", `/v1/orgs/${orgId}/vault/rotate`, {}],
			// The login vault and named secrets (DM38, DM39): a stored sign-in or a secret value is a credential.
			["POST", `/v1/orgs/${orgId}/vault/logins`, { domain: "app.example.com" }],
			["DELETE", "/v1/vault/logins/lgn_whatever"],
			["POST", `/v1/orgs/${orgId}/secret-names`, { name: "API_TOKEN" }],
			["PATCH", `/v1/orgs/${orgId}/secret-names/sec_whatever`, {}],
			["PUT", `/v1/orgs/${orgId}/secret-names/sec_whatever/value`, {}],
			// Sessions that hold agent credentials: a chat's agent in a terminal, and a sign-in's terminal.
			["POST", "/v1/chats/cht_whatever/terminal", {}],
			["DELETE", "/v1/chats/cht_whatever/terminal"],
			["POST", "/v1/agent-accounts/agt_whatever/login/terminal", {}],
		] as const) expect(await refused(method, path, payload)).toEqual([path, 403, "key_not_allowed"]);
		// Reading them is fine (the CLI seals with the vault's public key).
		expect((await withKey(secret, `/v1/orgs/${orgId}/members`)).status).toBe(200);
		expect((await withKey(secret, `/v1/orgs/${orgId}/vault`)).status).toBe(200);
		// Another organization's workspace is a 404, as for a stranger.
		expect((await withKey(secret, `/v1/workspaces/${otherWsId}`)).status).toBe(404);
	});

	test("an org key stays inside its organization and acts with no more than its creator's current role", async () => {
		const { secret } = await createKey(admin, `/v1/orgs/${orgId}/api-keys`, { name: "deploy", scopes: ["read", "write"], role: "admin" });
		expect(secret).toMatch(/^yard_ok_/);
		expect((await withKey(secret, `/v1/orgs/${orgId}/workspaces`)).status).toBe(200);
		expect((await withKey(secret, `/v1/workspaces/${wsId}`)).status).toBe(200);
		// The creator's own things and other organizations are out of reach.
		expect((await withKey(secret, "/v1/agent-accounts")).status).toBe(403);
		expect((await withKey(secret, "/v1/orgs")).status).toBe(403);
		expect((await withKey(secret, `/v1/orgs/${otherOrgId}`)).status).toBe(404);
		// As an admin it may change the org…
		expect((await withKey(secret, `/v1/orgs/${orgId}`, { method: "PATCH", json: { retentionDays: 90 } })).status).toBe(200);
		// …until its creator is demoted: a key never keeps what its owner lost.
		expect((await owner.patch(`/v1/orgs/${orgId}/members/${admin.id}`, { role: "member" })).status).toBe(200);
		expect((await withKey(secret, `/v1/orgs/${orgId}`, { method: "PATCH", json: { retentionDays: 30 } })).status).toBe(403);
		// A member cannot mint org keys, and nobody can give one the admin scope.
		expect((await admin.post(`/v1/orgs/${orgId}/api-keys`, { name: "x", scopes: ["read"] })).status).toBe(403);
		expect((await owner.post(`/v1/orgs/${orgId}/api-keys`, { name: "x", scopes: ["admin"] })).status).toBe(400);
	});

	test("revoked, expired, mistyped and unknown keys are refused; a rotated key's old secret lasts only the grace period", async () => {
		const { key, secret } = await personalKey("temp");
		expect(await readOrg(secret)).toBe(200);
		expect((await owner.delete(`/v1/me/api-keys/${key.id}`)).status).toBe(200);
		expect(await readOrg(secret)).toBe(401);

		const expiring = await personalKey("short", { expiresInDays: 1 });
		await t.deps.db.update(apiKey).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(apiKey.id, expiring.key.id));
		expect(await readOrg(expiring.secret)).toBe(401);

		expect(await readOrg(`${secret.slice(0, -1)}${secret.endsWith("0") ? "1" : "0"}`)).toBe(401);
		// Someone else cannot revoke my key.
		const mine = await personalKey("mine");
		expect((await admin.delete(`/v1/me/api-keys/${mine.key.id}`)).status).toBe(404);

		// After a rotation both secrets work for the grace period, then only the new one.
		const { key: ci, secret: old } = await personalKey("ci");
		const rotated = await json<{ secret: string; key: { previousExpiresAt: string | null } }>(owner.post(`/v1/me/api-keys/${ci.id}/rotate`, { graceHours: 1 }));
		expect(rotated.secret).not.toBe(old);
		expect(rotated.key.previousExpiresAt).not.toBeNull();
		expect([await readOrg(old), await readOrg(rotated.secret)]).toEqual([200, 200]);
		await t.deps.db.update(apiKey).set({ previousExpiresAt: new Date(Date.now() - 1000) }).where(eq(apiKey.id, ci.id));
		expect([await readOrg(old), await readOrg(rotated.secret)]).toEqual([401, 200]);
		// Rotating with no grace stops the old secret at once.
		const again = await json<{ secret: string }>(owner.post(`/v1/me/api-keys/${ci.id}/rotate`, { graceHours: 0 }));
		expect([await readOrg(rotated.secret), await readOrg(again.secret)]).toEqual([401, 200]);
	});

	test("the CLI's device sign-in hands the key over exactly once, logout revokes it, and a denied one never yields a key", async () => {
		const started = await cliStart({ hostname: "alex-mbp", scopes: ["read", "write"] });
		expect(started.verifyUrl).toContain(`/cli/login?code=${started.code}`);
		expect(await cliPoll(started.deviceToken)).toEqual({ status: "pending" });

		const shown = await json(owner.get(`/v1/cli/login/${started.code.toLowerCase()}`));
		expect(shown).toMatchObject({ hostname: "alex-mbp", status: "pending" });
		expect((await owner.post(`/v1/cli/login/${started.code}/approve`)).status).toBe(200);
		expect((await owner.post(`/v1/cli/login/${started.code}/approve`)).status).toBe(409);

		const first = await cliPoll(started.deviceToken);
		expect(first.status).toBe("approved");
		expect(first.key).toMatch(/^yard_pk_/);
		expect(await cliPoll(started.deviceToken)).toEqual({ status: "expired" });

		const keys = await json<{ keys: { name: string }[] }>(owner.get("/v1/me/api-keys"));
		expect(keys.keys.map((k) => k.name)).toContain("yard CLI on alex-mbp");
		expect((await withKey(first.key!, "/v1/auth/me")).status).toBe(200);
		expect((await withKey(first.key!, "/v1/cli/logout", { method: "POST" })).status).toBe(200);
		expect((await withKey(first.key!, "/v1/auth/me")).status).toBe(401);
		// A browser session is told to sign out in the app instead.
		expect((await owner.post("/v1/cli/logout")).status).toBe(400);

		const denied = await cliStart({ hostname: "ci" });
		expect((await owner.post(`/v1/cli/login/${denied.code}/deny`)).status).toBe(200);
		expect(await cliPoll(denied.deviceToken)).toEqual({ status: "denied" });
		expect((await owner.post(`/v1/cli/login/${denied.code}/approve`)).status).toBe(409);
	});
});
