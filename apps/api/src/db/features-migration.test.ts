/**
 * The migration that made calendar, insights, feedback and preview core features (0178, spec D5): every install of
 * their old mods, from any source and at any scope, becomes a feature switch. The org's install is the org's switch, a
 * workspace's is its project's, an old container-project's lands on its project when that has none of its own, and a
 * person's is their own switch. An explicit off wins where installs meet. Nothing is dropped: the mod_install rows stay.
 */
import { expect, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { tempDir } from "@yard/shared/testing";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const MIGRATIONS = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "drizzle");
const TAG = "0178_";

test("every install of a folded feature mod becomes its switch; an explicit off wins; the installs stay", async () => {
	const before = tempDir("yard-mig-");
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
			insert into org (id, slug, name) values ('org_a', 'a', 'A');
			insert into "user" (id, name, email, password_hash) values ('usr_mia', 'Mia', 'mia@example.com', 'x');
			insert into project (id, org_id, slug, name) values ('ws_shop', 'org_a', 'shop', 'Shop'), ('ws_docs', 'org_a', 'docs', 'Docs');
			insert into container (id, workspace_id, slug, title, instructions) values ('ctr_1', 'ws_docs', 'one', 'One', ''), ('ctr_2', 'ws_docs', 'two', 'Two', ''), ('ctr_3', 'ws_shop', 'three', 'Three', '');
			insert into mod_install (id, org_id, mod_id, scope, scope_id, source, version, enabled, settings) values
				-- The org turned the calendar off; docs runs a local copy under the same id, on: docs' switch is on.
				('mi_1', 'org_a', 'calendar', 'org', 'org_a', 'byyard', '1.0.0', false, '{"week":"mon"}'),
				('mi_2', 'org_a', 'calendar', 'workspace', 'ws_docs', 'local', '0.1.0', true, null),
				-- A git copy of insights, on in the shop.
				('mi_3', 'org_a', 'insights', 'workspace', 'ws_shop', 'git', '2.0.0', true, null),
				-- Two container-projects of docs: one off, so the docs project's preview is off.
				('mi_4', 'org_a', 'preview', 'project', 'ctr_1', 'byyard', '1.0.0', true, null),
				('mi_5', 'org_a', 'preview', 'project', 'ctr_2', 'byyard', '1.0.0', false, null),
				-- The shop has its own insights install, so its container's does not override it.
				('mi_6', 'org_a', 'insights', 'project', 'ctr_3', 'byyard', '1.0.0', false, null),
				-- Mia switched feedback off for herself.
				('mi_7', 'org_a', 'feedback', 'user', 'usr_mia', 'registry', '1.0.0', false, null),
				-- Not a switchable feature: no switch.
				('mi_8', 'org_a', 'jira', 'org', 'org_a', 'byyard', '1.0.0', true, null);
		`);
		await migrate(db, { migrationsFolder: MIGRATIONS });

		const switches = (await client.query<Record<string, unknown>>(`select feature, scope, scope_id, enabled, settings, migrated_from from feature_switch order by feature, scope, scope_id`)).rows;
		expect(switches).toEqual([
			{ feature: "calendar", scope: "org", scope_id: "org_a", enabled: false, settings: { week: "mon" }, migrated_from: "mi_1" },
			{ feature: "calendar", scope: "project", scope_id: "ws_docs", enabled: true, settings: null, migrated_from: "mi_2" },
			{ feature: "feedback", scope: "user", scope_id: "usr_mia", enabled: false, settings: null, migrated_from: "mi_7" },
			{ feature: "insights", scope: "project", scope_id: "ws_shop", enabled: true, settings: null, migrated_from: "mi_3" },
			{ feature: "preview", scope: "project", scope_id: "ws_docs", enabled: false, settings: null, migrated_from: "mi_5" },
		]);
		expect((await client.query<{ n: number }>(`select count(*)::int as n from mod_install`)).rows[0]!.n).toBe(8);
	} finally {
		await client.close();
	}
}, 120_000);
