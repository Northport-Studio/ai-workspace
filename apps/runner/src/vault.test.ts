/**
 * The org vault end to end (decision 22): a real API on PGlite and real runners with the process driver.
 * The first org runner makes the vault; another runner opens nothing until an org admin approves it, and
 * nothing again once revoked. The API only ever holds the public key and keys wrapped for runners.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { generateKeyPair, open, secretAad, seal, sealSecret, wrapKey } from "@yard/shared/vault";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";

let stack: TestStack;
let alex: Person;
let sam: Person;
let orgId: string;
let first: { runnerId: string; test: TestRunner };
let second: { runnerId: string; test: TestRunner };

type OrgVault = {
	vault: { id: string; publicKey: string; fingerprint: string } | null;
	holders: { runnerId: string; online: boolean; ready: boolean; fingerprint: string | null }[];
	pending: { runnerId: string; fingerprint: string | null }[];
	canManage: boolean;
};

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	sam = await stack.signUp("sam@northport.dev", "Sam Lee");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	first = await stack.startRunner(alex, orgId, "first");
});
afterAll(async () => {
	await stack.stop();
});

const vaultOf = () => alex.json<OrgVault>(`/v1/orgs/${orgId}/vault`);

describe("runner encryption keys and org vaults", () => {
	test("each runner keeps an X25519 key in <dataDir>/vault.key (0600), vouched for by its device key", async () => {
		const file = join(first.test.runner.config.dataDir, "vault.key");
		expect(existsSync(file)).toBe(true);
		expect(statSync(file).mode & 0o777).toBe(0o600);
		const saved = JSON.parse(readFileSync(file, "utf8")) as { publicKey: string };
		const { runner } = (await import("../../api/src/db/schema/index.ts")) as typeof import("../../api/src/db/schema/index.ts");
		const rows = await stack.api.deps.db.select().from(runner);
		expect(rows.find((r) => r.id === first.runnerId)?.encryptionPublicKey).toBe(saved.publicKey);
	});

	test("the org's first capable runner makes its one vault; the API keeps only the public key and wrapped keys", async () => {
		await until(async () => (await vaultOf()).vault !== null, 8000, "vault");
		const v = await vaultOf();
		expect(v.vault!.fingerprint).toMatch(/^[0-9a-z]{4}(-[0-9a-z]{4}){4}$/);
		expect(v.holders).toEqual([expect.objectContaining({ runnerId: first.runnerId, ready: true })]);
		expect(first.test.runner.vault.holds(v.vault!.id)).toBe(true);
		const { orgVault, vaultGrant } = (await import("../../api/src/db/schema/index.ts")) as typeof import("../../api/src/db/schema/index.ts");
		expect(await stack.api.deps.db.select().from(orgVault)).toHaveLength(1);
		const grants = await stack.api.deps.db.select().from(vaultGrant);
		expect(grants).toHaveLength(1);
		expect(grants[0]!.wrappedPrivateKey).toMatch(/^yk1\./);
	});

	test("a sealed secret opens on the holder only", async () => {
		const v = (await vaultOf()).vault!;
		const aad = secretAad("org", orgId, "monitor-env:mvar_test");
		const sealed = await seal(v, "tok-very-secret-4242", aad);
		expect(await first.test.runner.vault.open(sealed, aad)).toBe("tok-very-secret-4242");
		await expect(first.test.runner.vault.open(sealed, `${aad}x`)).rejects.toMatchObject({ code: "vault_open_failed" });
	});

	test("a second runner gets nothing until an admin approves it, and loses it when revoked", async () => {
		second = await stack.startRunner(alex, orgId, "second");
		const v = (await vaultOf()).vault!;
		const aad = secretAad("org", orgId, "app-env:aen_test");
		const sealed = await seal(v, "postgres://u:pw@db/app", aad);

		await until(async () => (await vaultOf()).pending.some((p) => p.runnerId === second.runnerId), 8000, "pending runner");
		const pending = (await vaultOf()).pending.find((p) => p.runnerId === second.runnerId)!;
		expect(pending.fingerprint).toMatch(/^[0-9a-z]{4}(-[0-9a-z]{4}){4}$/);
		expect(second.test.runner.vault.holds(v.id)).toBe(false);
		await expect(second.test.runner.vault.open(sealed, aad)).rejects.toMatchObject({ code: "vault_missing" });

		// Someone outside the org cannot approve (404, as for anything of another org).
		expect((await sam.request(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "POST", json: {} })).status).toBe(404);

		const approved = await alex.json<OrgVault>(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "POST", json: {} });
		expect(approved.holders.map((h) => h.runnerId).sort()).toEqual([first.runnerId, second.runnerId].sort());
		await until(() => second.test.runner.vault.holds(v.id), 8000, "second runner loads the vault");
		expect(await second.test.runner.vault.open(sealed, aad)).toBe("postgres://u:pw@db/app");

		await alex.json<OrgVault>(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "DELETE" });
		await until(() => !second.test.runner.vault.holds(v.id), 8000, "second runner forgets the vault");
		await expect(second.test.runner.vault.open(sealed, aad)).rejects.toMatchObject({ code: "vault_missing" });
		expect((await vaultOf()).pending.map((p) => p.runnerId)).toContain(second.runnerId);
	});

	test("an approved runner gets its key again on every connect", async () => {
		await alex.json<OrgVault>(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "POST", json: {} });
		const v = (await vaultOf()).vault!;
		await until(() => second.test.runner.vault.holds(v.id), 8000, "granted");
		second.test.runner.link!.stop();
		const again = second.test.runner.connect(stack.url, second.test.runner.link!.token, { backoffMinMs: 40 });
		await again.waitUntilConnected(10_000);
		await until(() => second.test.runner.vault.holds(v.id), 8000, "reloaded after reconnect");
	});
});

describe("a runner process that restarts", () => {
	test("on the same data directory it opens its vault again", async () => {
		const v = (await vaultOf()).vault!;
		await until(() => second.test.runner.vault.holds(v.id), 8000, "granted");
		const token = second.test.runner.link!.token;
		await second.test.stop();
		const again = createTestRunner({ RUNNER_DATA_DIR: second.test.dataDir });
		await again.runner.connect(stack.url, token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
		second = { ...second, test: again };
		await until(() => again.runner.vault.holds(v.id), 8000, "the restarted runner loads the vault");
	});
});

describe("moving master-key secrets into the vault", () => {
	test("legacy customer secrets are sealed for the org's vault and their master-key rows deleted; Yard's own stay", async () => {
		const { deps } = stack.api;
		const v = (await vaultOf()).vault!;
		await deps.secrets.put("org", orgId, "monitor-env:mvar_legacy", "legacy-monitor-token-7781");
		await deps.secrets.put("org", orgId, "app-db:hdb_legacy", JSON.stringify({ user: "app", password: "legacy-db-pw-1192", database: "app" }));
		await deps.secrets.put("user", alex.id, "agent:agt_legacy", "key:sk-legacy-agent-key-5530");
		await deps.secrets.put("user", alex.id, "totp", "JBSWY3DPEHPK3PXP");
		await deps.secrets.put("user", alex.id, "github", "gho_legacy_github_token");

		const report = await deps.vaultMigration.run();
		expect(report).toMatchObject({ moved: 3, left: 0 });
		expect(await deps.vaultMigration.legacy()).toEqual([]);
		expect(await deps.secrets.get("org", orgId, "monitor-env:mvar_legacy")).toBeNull();
		// Yard's own secrets and personal GitHub tokens stay under the master key.
		expect(await deps.secrets.get("user", alex.id, "totp")).toBe("JBSWY3DPEHPK3PXP");
		expect(await deps.secrets.get("user", alex.id, "github")).toBe("gho_legacy_github_token");

		const { forRunner } = await import("../../api/src/lib/vault.ts");
		const opened = async (scope: "user" | "org", owner: string, name: string) => {
			const row = (await deps.sealed.get(scope, owner, name))!;
			expect(row.vaultId).toBe(v.id);
			const { sealed, aad } = forRunner(row);
			return first.test.runner.vault.open(sealed, aad);
		};
		expect(await opened("org", orgId, "monitor-env:mvar_legacy")).toBe("legacy-monitor-token-7781");
		expect(JSON.parse(await opened("org", orgId, "app-db:hdb_legacy"))).toMatchObject({ password: "legacy-db-pw-1192" });
		// An agent API key loses its `key:` marker once sealed, as one added through the sealed form.
		expect(await opened("user", alex.id, "agent:agt_legacy")).toBe("sk-legacy-agent-key-5530");

		// A second pass has nothing left to do.
		expect(await deps.vaultMigration.run()).toEqual({ moved: 0, left: 0, orgsWaiting: 0 });
	});

	test("with CUSTOMER_SECRETS_SEALED the master-key store refuses customer secrets and keeps Yard's own", async () => {
		const { deps } = stack.api;
		const { isYardOwnSecret } = await import("../../api/src/lib/vault-migrate.ts");
		const before = deps.secrets.refuse;
		deps.secrets.refuse = (scope, name) => !isYardOwnSecret(scope, name);
		try {
			await expect(deps.secrets.put("org", orgId, "monitor-env:mvar_plain", "nope")).rejects.toMatchObject({ code: "secret_not_sealed" });
			await expect(deps.secrets.put("user", alex.id, "agent:agt_plain", "key:nope")).rejects.toMatchObject({ code: "secret_not_sealed" });
			await deps.secrets.put("user", alex.id, "totp:pending", "JBSWY3DPEHPK3PXQ");
			await deps.secrets.put("user", alex.id, "github", "gho_still_here");
			await deps.secrets.put("instance", "direct", "ticket-key", "{}");
		} finally {
			deps.secrets.refuse = before;
		}
	});
});

describe("incident evidence", () => {
	test("a holder masks sealed secrets wherever they still appear (vault.redact); the API opens none", async () => {
		const { deps } = stack.api;
		const v = (await vaultOf()).vault!;
		await deps.sealed.put("org", orgId, "monitor-env:mvar_evidence", v.id, await sealSecret(v, "org", orgId, "leaky-token-6620"));
		const { forRunner } = await import("../../api/src/lib/vault.ts");
		const row = (await deps.sealed.get("org", orgId, "monitor-env:mvar_evidence"))!;
		const evidence = [{ id: "ev1", sourceType: "step_result", sourceId: "r1", occurredAt: new Date().toISOString(), title: "GET /health", detail: { error: "upstream said leaky-token-6620", nested: ["Bearer leaky-token-6620"] } }];
		const masked = await deps.links.call(first.runnerId, "vault.redact", { values: [forRunner(row)], evidence });
		const text = JSON.stringify(masked.evidence);
		expect(text).not.toContain("leaky-token-6620");
		expect(text).toContain("GET /health");
		// A runner without the vault cannot unmask anything: it refuses.
		await alex.json(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "DELETE" });
		await until(() => !second.test.runner.vault.holds(v.id), 8000, "second runner forgets the vault");
		await expect(deps.links.call(second.runnerId, "vault.redact", { values: [forRunner(row)], evidence })).rejects.toMatchObject({ code: "vault_missing" });
		await alex.json(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "POST", json: {} });
		await until(() => second.test.runner.vault.holds(v.id), 8000, "second runner holds the vault again");
	});
});

describe("rotating the vault", () => {
	test("every envelope is sealed again for a new key, holders get it, and the old key opens nothing sealed after", async () => {
		const { deps } = stack.api;
		const before = (await vaultOf()).vault!;
		const oldKey = first.test.runner.vault.privateKey(before.id);
		const made = await sealSecret(before, "org", orgId, "rotate-me-token-3317");
		await deps.sealed.put("org", orgId, "monitor-env:mvar_rotate", before.id, made);
		const count = (await deps.sealed.ofVault(before.id)).length;

		// Only org admins rotate, and nobody outside the org.
		expect((await sam.request(`/v1/orgs/${orgId}/vault/rotate`, { method: "POST", json: {} })).status).toBe(404);
		const after = await alex.json<OrgVault & { legacySecrets: number }>(`/v1/orgs/${orgId}/vault/rotate`, { method: "POST", json: {} });
		expect(after.vault!.id).not.toBe(before.id);
		expect(after.vault!.fingerprint).not.toBe(before.fingerprint);
		expect(after.legacySecrets).toBe(0);

		const { forRunner } = await import("../../api/src/lib/vault.ts");
		const { orgVault } = (await import("../../api/src/db/schema/index.ts")) as typeof import("../../api/src/db/schema/index.ts");
		expect((await stack.api.deps.db.select().from(orgVault)).map((v) => v.id)).toEqual([after.vault!.id]);
		expect(await deps.sealed.ofVault(before.id)).toEqual([]);
		expect(await deps.sealed.ofVault(after.vault!.id)).toHaveLength(count);

		// Both holders carry on with the new key, and forget the old one.
		await until(() => first.test.runner.vault.holds(after.vault!.id) && second.test.runner.vault.holds(after.vault!.id), 8000, "holders load the new key");
		expect(first.test.runner.vault.holds(before.id)).toBe(false);
		const row = (await deps.sealed.get("org", orgId, "monitor-env:mvar_rotate"))!;
		const { sealed, aad } = forRunner(row);
		expect(await second.test.runner.vault.open(sealed, aad)).toBe("rotate-me-token-3317");

		// A machine that kept the old key opens neither the re-sealed secret nor anything sealed after.
		await expect(open(oldKey, sealed, aad)).rejects.toThrow();
		const fresh = await sealSecret(after.vault!, "org", orgId, "new-after-rotation");
		await expect(open(oldKey, fresh.sealed, `secret:org:${orgId}:sealed:${fresh.id}`)).rejects.toThrow();
		// And the API refuses an envelope sealed for the old vault.
		await expect(deps.sealed.put("org", orgId, "monitor-env:mvar_stale", after.vault!.id, await sealSecret(before, "org", orgId, "stale"))).rejects.toMatchObject({ code: "vault_mismatch" });
	});
});

describe("a grant approved while every holder is away", () => {
	test("is wrapped once a holder process starts again, though it loads its own keys only on connect", async () => {
		const v = (await vaultOf()).vault!;
		const token = first.test.runner.link!.token;
		await alex.json(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "DELETE" });
		await until(() => !second.test.runner.vault.holds(v.id), 8000, "second runner forgets the vault");
		await first.test.stop();
		await until(async () => !(await vaultOf()).holders.find((h) => h.runnerId === first.runnerId)?.online, 8000, "holder offline");

		await alex.json(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "POST", json: {} });
		expect((await vaultOf()).holders.find((h) => h.runnerId === second.runnerId)?.ready).toBe(false);

		// A new process: nothing in memory until the API hands it its keys.
		const again = createTestRunner({ RUNNER_DATA_DIR: first.test.dataDir });
		await again.runner.connect(stack.url, token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
		first = { ...first, test: again };
		await until(() => again.runner.vault.holds(v.id), 8000, "the holder loads the vault");
		await until(() => second.test.runner.vault.holds(v.id), 8000, "the waiting runner gets its key");
		expect((await vaultOf()).holders.find((h) => h.runnerId === second.runnerId)?.ready).toBe(true);
	}, 30_000);
});

describe("a vault no online runner can share", () => {
	type Status = Omit<OrgVault, "holders"> & { reachable: boolean; sealedSecrets: number; holders: { runnerId: string; ready: boolean; loaded: boolean; error: string | null }[] };

	test("shows the failures on the Runners page instead of a silent wait, and an admin resets it", async () => {
		const { deps } = stack.api;
		const { vaultGrant } = (await import("../../api/src/db/schema/index.ts")) as typeof import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		const harbor = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Harbor" } })).id;
		const status = () => alex.json<Status>(`/v1/orgs/${harbor}/vault`);
		const holder = async (runnerId: string) => (await status()).holders.find((h) => h.runnerId === runnerId);
		const h1 = await stack.startRunner(alex, harbor, "harbor-1");
		await until(async () => !!(await holder(h1.runnerId))?.loaded, 8000, "the first runner makes and loads the vault");
		const old = (await status()).vault!;
		expect((await status()).reachable).toBe(true);
		// A holder that opens the key is online: nothing to reset.
		expect((await alex.request(`/v1/orgs/${harbor}/vault/reset`, { method: "POST", json: {} })).status).toBe(409);
		await deps.sealed.put("org", harbor, "monitor-env:mvar_lost", old.id, await sealSecret(old, "org", harbor, "lost-with-the-old-vault"));
		expect((await status()).sealedSecrets).toBe(1);

		// Its wrapped key no longer opens (as with a key the runner never really loaded): the next connect says so.
		const elsewhere = await generateKeyPair();
		const wrongly = await wrapKey({ id: h1.runnerId, publicKey: elsewhere.publicKey }, { id: old.id, privateKey: (await generateKeyPair()).privateKey });
		await deps.db.update(vaultGrant).set({ wrappedPrivateKey: wrongly }).where(eq(vaultGrant.runnerId, h1.runnerId));
		h1.test.runner.link!.stop();
		await h1.test.runner.connect(stack.url, h1.test.runner.link!.token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
		await until(async () => !!(await holder(h1.runnerId))?.error, 8000, "the failed load is recorded");
		expect(await holder(h1.runnerId)).toMatchObject({ ready: true, loaded: false });
		expect(h1.test.runner.vault.holds(old.id)).toBe(false);
		expect((await status()).reachable).toBe(false);

		// A runner approved now cannot get the key, and the grant says why rather than "waiting".
		const h2 = await stack.startRunner(alex, harbor, "harbor-2");
		await until(async () => (await status()).pending.some((p) => p.runnerId === h2.runnerId), 8000, "pending runner");
		await alex.json(`/v1/orgs/${harbor}/vault/grants/${h2.runnerId}`, { method: "POST", json: {} });
		expect(await holder(h2.runnerId)).toMatchObject({ ready: false, error: expect.stringContaining("harbor-1 could not share the key") });

		// Only the org's admins reset it, and nobody outside the org.
		expect((await sam.request(`/v1/orgs/${harbor}/vault/reset`, { method: "POST", json: {} })).status).toBe(404);
		const after = await alex.json<Status>(`/v1/orgs/${harbor}/vault/reset`, { method: "POST", json: {} });
		expect(after.vault!.id).not.toBe(old.id);
		expect(after.sealedSecrets).toBe(0);
		expect(await deps.sealed.get("org", harbor, "monitor-env:mvar_lost")).toBeNull();
		// Both runners approved for the old vault hold the new one.
		await until(() => h1.test.runner.vault.holds(after.vault!.id) && h2.test.runner.vault.holds(after.vault!.id), 8000, "both runners load the new vault");
		await until(async () => (await status()).holders.every((h) => h.ready && h.loaded && !h.error), 8000, "holders loaded");
		expect((await status()).reachable).toBe(true);
	}, 30_000);
});
