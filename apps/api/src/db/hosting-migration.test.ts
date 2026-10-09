/**
 * The migration that folded hosters into runners (0047): every hoster becomes a hosting-only runner with the same id,
 * token hash and device pin, its domain verified (`migrated`), the newer of two overlapping claims pending, and the
 * apps that ran on it still pointing at it.
 */
import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const MIGRATIONS = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "drizzle");
const TAG = "0047_";

test("hosters become hosting-only runners with their token, device pin and domain", async () => {
	// The migrations up to the one before, then a few hosters, then the rest.
	const before = mkdtempSync(join(tmpdir(), "yard-mig-"));
	cpSync(MIGRATIONS, before, { recursive: true });
	const journalFile = join(before, "meta", "_journal.json");
	const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
	journal.entries = journal.entries.slice(0, journal.entries.findIndex((e) => e.tag.startsWith(TAG)));
	writeFileSync(journalFile, JSON.stringify(journal));

	const client = new PGlite();
	const db = drizzle(client);
	try {
		await migrate(db, { migrationsFolder: before });
		await client.exec(`
			insert into org (id, slug, name) values ('org_a', 'a', 'A'), ('org_b', 'b', 'B');
			insert into hoster (id, scope, org_id, name, token_hash, domain, tls_mode, capabilities, device_public_key, device_machine_id_hash, device_hostname, created_at) values
				('hst_official', 'official', null, 'Official', 'hash-0', 'apps.yard.dev', 'manual', '{"maxApps":20,"buildCpus":4,"memoryMb":1,"os":"linux","arch":"x64","hostname":"h"}', 'pk-0', 'm-0', 'h0', now() - interval '3 day'),
				('hst_a', 'org', 'org_a', 'A hoster', 'hash-a', 'Example.com', 'off', null, 'pk-a', 'm-a', 'ha', now() - interval '2 day'),
				('hst_b', 'org', 'org_b', 'B hoster', 'hash-b', 'preview.example.com', 'off', null, null, null, null, now() - interval '1 day');
		`);
		await migrate(db, { migrationsFolder: MIGRATIONS });

		const runners = (await client.query<Record<string, unknown>>(`select id, scope, org_id, token_hash, device_public_key, device_machine_id_hash, hosting_enabled, hosting_domain, hosting_tls, accepts_workspaces, hosting_capabilities from runner order by id`)).rows;
		expect(runners).toEqual([
			{ id: "hst_a", scope: "org", org_id: "org_a", token_hash: "hash-a", device_public_key: "pk-a", device_machine_id_hash: "m-a", hosting_enabled: true, hosting_domain: "example.com", hosting_tls: "off", accepts_workspaces: false, hosting_capabilities: null },
			{ id: "hst_b", scope: "org", org_id: "org_b", token_hash: "hash-b", device_public_key: null, device_machine_id_hash: null, hosting_enabled: true, hosting_domain: "preview.example.com", hosting_tls: "off", accepts_workspaces: false, hosting_capabilities: null },
			{ id: "hst_official", scope: "official", org_id: null, token_hash: "hash-0", device_public_key: "pk-0", device_machine_id_hash: "m-0", hosting_enabled: true, hosting_domain: "apps.yard.dev", hosting_tls: "manual", accepts_workspaces: false, hosting_capabilities: { docker: true, maxApps: 20, lastError: null } },
		]);
		const domains = (await client.query<Record<string, unknown>>(`select runner_id, domain, status, method from hosting_domain order by runner_id`)).rows;
		// B's domain is under A's, in another org, and newer: it waits for its TXT record.
		expect(domains).toEqual([
			{ runner_id: "hst_a", domain: "example.com", status: "verified", method: "migrated" },
			{ runner_id: "hst_b", domain: "preview.example.com", status: "pending", method: null },
			{ runner_id: "hst_official", domain: "apps.yard.dev", status: "verified", method: "migrated" },
		]);
		expect((await client.query<{ t: string | null }>(`select to_regclass('hoster')::text as t`)).rows[0]!.t).toBeNull();
		// The renamed columns point at runners now.
		const fks = (await client.query<{ conname: string }>(`select conname from pg_constraint where conname in ('hosted_instance_runner_id_runner_id_fk', 'workspace_apps_runner_id_runner_id_fk') order by conname`)).rows.map((r) => r.conname);
		expect(fks).toEqual(["hosted_instance_runner_id_runner_id_fk", "workspace_apps_runner_id_runner_id_fk"]);
	} finally {
		await client.close();
		rmSync(before, { recursive: true, force: true });
	}
});
