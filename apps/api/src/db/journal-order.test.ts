/**
 * Drizzle only runs a migration whose journal `when` is newer than the newest one applied, so a migration generated on
 * a parallel branch with an older timestamp is silently skipped on every existing database. 0074 was; 0075 repairs it.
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
// Already shipped out of order; 0075 re-applies 0074 idempotently.
const KNOWN_OUT_OF_ORDER = new Set(["0074_hesitant_sunspot"]);

type Journal = { entries: { tag: string; when: number }[] };
const readJournal = (dir: string) => JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as Journal;

test("journal timestamps only go up", () => {
	const { entries } = readJournal(MIGRATIONS);
	const outOfOrder = entries.filter((e, i) => i > 0 && e.when <= entries[i - 1]!.when && !KNOWN_OUT_OF_ORDER.has(e.tag)).map((e) => e.tag);
	expect(outOfOrder).toEqual([]);
});

const runnerColumns = async (client: PGlite) =>
	(await client.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'runner' and column_name like 'token_rotated_%' order by column_name`)).rows.map((r) => r.column_name);

test("a database that skipped 0074 gets its columns from 0075", async () => {
	const before = mkdtempSync(join(tmpdir(), "yard-mig-"));
	cpSync(MIGRATIONS, before, { recursive: true });
	const journal = readJournal(before);
	journal.entries = journal.entries.slice(0, journal.entries.findIndex((e) => e.tag.startsWith("0074_")));
	writeFileSync(join(before, "meta", "_journal.json"), JSON.stringify(journal));

	const client = new PGlite();
	try {
		await migrate(drizzle(client), { migrationsFolder: before });
		expect(await runnerColumns(client)).toEqual([]);
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		expect(await runnerColumns(client)).toEqual(["token_rotated_at", "token_rotated_by"]);
	} finally {
		await client.close();
		rmSync(before, { recursive: true, force: true });
	}
});

test("0075 is a no-op where 0074 already ran", async () => {
	const client = new PGlite();
	try {
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		expect(await runnerColumns(client)).toEqual(["token_rotated_at", "token_rotated_by"]);
		const fks = (await client.query(`select 1 from pg_constraint where conname = 'runner_token_rotated_by_user_id_fk'`)).rows;
		expect(fks).toHaveLength(1);
	} finally {
		await client.close();
	}
});
