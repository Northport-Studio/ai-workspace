/**
 * Drizzle only runs a migration whose journal `when` is newer than the newest one applied, so a migration generated on
 * a parallel branch with an older timestamp is silently skipped on every existing database. 0074 and 0101 were; 0075 and 0102 repair them.
 */
import { expect, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { tempDir } from "@yard/shared/testing";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { pgliteImage } from "./pglite-image.ts";

const MIGRATIONS = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "drizzle");
// Already shipped out of order; 0075 re-applies 0074 and 0102 re-applies 0101, idempotently.
const KNOWN_OUT_OF_ORDER = new Set(["0074_hesitant_sunspot", "0101_known_stone_men"]);

type Journal = { entries: { tag: string; when: number }[] };
const readJournal = (dir: string) => JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as Journal;

test("journal timestamps only go up", () => {
	const { entries } = readJournal(MIGRATIONS);
	const outOfOrder = entries.filter((e, i) => i > 0 && e.when <= entries[i - 1]!.when && !KNOWN_OUT_OF_ORDER.has(e.tag)).map((e) => e.tag);
	expect(outOfOrder).toEqual([]);
});

const kvmColumn = async (client: PGlite) =>
	(await client.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'project' and column_name = 'use_kvm'`)).rows.map((r) => r.column_name);

const runnerColumns = async (client: PGlite) =>
	(await client.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name in ('runner', 'machine') and column_name like 'token_rotated_%' order by column_name`)).rows.map((r) => r.column_name);

test("a database that skipped 0074 gets its columns from 0075", async () => {
	const before = tempDir("yard-mig-");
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
	}
});

test("0075 is a no-op where 0074 already ran", async () => {
	// The tests' template database has run every migration already; running them again changes nothing.
	const client = new PGlite({ loadDataDir: await pgliteImage(MIGRATIONS) });
	try {
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		expect(await runnerColumns(client)).toEqual(["token_rotated_at", "token_rotated_by"]);
		const fks = (await client.query(`select 1 from pg_constraint where conname = 'machine_token_rotated_by_user_id_fk'`)).rows;
		expect(fks).toHaveLength(1);
		expect(await kvmColumn(client)).toEqual(["use_kvm"]);
	} finally {
		await client.close();
	}
});

test("a database that skipped 0101 gets use_kvm from 0102", async () => {
	const before = tempDir("yard-mig-");
	cpSync(MIGRATIONS, before, { recursive: true });
	const journal = readJournal(before);
	journal.entries = journal.entries.slice(0, journal.entries.findIndex((e) => e.tag.startsWith("0101_")));
	writeFileSync(join(before, "meta", "_journal.json"), JSON.stringify(journal));

	const client = new PGlite();
	try {
		await migrate(drizzle(client), { migrationsFolder: before });
		expect(await kvmColumn(client)).toEqual([]);
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		expect(await kvmColumn(client)).toEqual(["use_kvm"]);
	} finally {
		await client.close();
	}
});
