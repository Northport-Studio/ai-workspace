/**
 * The org vault end to end (decision 22): a real API on PGlite and real runners with the process driver.
 * The first org runner makes the vault; another runner opens nothing until an org admin approves it, and
 * nothing again once revoked. The API only ever holds the public key and keys wrapped for runners.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { secretAad, seal } from "@yard/shared/vault";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

let stack: TestStack;
let alex: Person;
let sam: Person;
let orgId: string;
let first: { runnerId: string; test: TestRunner };
let second: { runnerId: string; test: TestRunner };

type OrgVault = {
	vault: { id: string; publicKey: string; fingerprint: string } | null;
	holders: { runnerId: string; ready: boolean; fingerprint: string | null }[];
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
