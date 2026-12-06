/**
 * The migration that dropped a cycle's milestones (0134): each key date with a name and a day becomes a point among the
 * cycle's phases, in order; one without either is left out, and a cycle with none keeps its phases. Then the column goes.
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
const TAG = "0134_";

test("a cycle's milestones become points among its phases, and the column goes", async () => {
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
		const build = JSON.stringify([{ id: "p1", kind: "phase", name: "Build", from: "2026-11-02", to: "2026-11-08" }]);
		await client.exec(`
			insert into "user" (id, email, name, password_hash) values ('usr_owner', 'owner@northport.dev', 'Owner', 'x');
			insert into org (id, slug, name) values ('org_a', 'a', 'A');
			insert into workspace (id, org_id, slug, name, status, created_by) values ('wsp_a', 'org_a', 'atlas', 'Atlas', 'ready', 'usr_owner');
			insert into cycle (id, workspace_id, name, starts_on, ends_on, milestones, created_by) values
				('cyc_dates', 'wsp_a', 'Cycle 1', '2026-11-02', '2026-11-15', '[{"label":"Code freeze","on":"2026-11-12"},{"label":"","on":"2026-11-13"},{"label":"Demo","on":"soon"},{"label":"Release","on":"2026-11-15"}]', 'usr_owner'),
				('cyc_none', 'wsp_a', 'Cycle 2', '2026-11-16', '2026-11-29', '[]', 'usr_owner');
			update cycle set phases = '${build}' where id = 'cyc_none';
		`);
		await migrate(db, { migrationsFolder: MIGRATIONS });

		const rows = (await client.query<{ id: string; phases: unknown }>(`select id, phases from cycle order by id`)).rows;
		expect(rows).toEqual([
			{
				id: "cyc_dates",
				phases: [
					{ id: "m1", kind: "point", name: "Code freeze", from: "2026-11-12" },
					{ id: "m4", kind: "point", name: "Release", from: "2026-11-15" },
				],
			},
			{ id: "cyc_none", phases: JSON.parse(build) },
		]);
		expect((await client.query(`select 1 from information_schema.columns where table_name = 'cycle' and column_name = 'milestones'`)).rows).toEqual([]);

		// Migrating again changes nothing.
		await migrate(db, { migrationsFolder: MIGRATIONS });
		expect((await client.query(`select id, phases from cycle order by id`)).rows).toEqual(rows);
	} finally {
		await client.close();
		rmSync(before, { recursive: true, force: true });
	}
});
