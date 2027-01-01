/**
 * DM44: the gated cleanup SQL, applied in order on a PGlite copy of the migrated schema. Each step removes only what
 * it names; every other table, and every row in it, is still there. None of the files is in the default migration run.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS_DIR } from "../../db/client.ts";
import { pgliteImage } from "../../db/pglite-image.ts";
import { CLEANUP_STEPS, cleanupStatements } from "./cleanup.ts";

let client: PGlite;
beforeAll(async () => {
	client = new PGlite({ loadDataDir: await pgliteImage(MIGRATIONS_DIR) });
});
afterAll(() => client.close());

const tables = async () => (await client.query<{ t: string }>(`select table_name as t from information_schema.tables where table_schema = 'public' order by 1`)).rows.map((r) => r.t);
const columns = async (table: string) => (await client.query<{ c: string }>(`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = $1 order by 1`, [table])).rows.map((r) => r.c);
const counts = async (names: string[]) => Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await client.query<{ n: number }>(`select count(*)::int as n from "${n}"`)).rows[0]!.n] as const)));
/** Tables whose foreign keys point at `table`. */
const referencing = async (table: string) =>
	(
		await client.query<{ t: string }>(
			`select distinct tc.table_name as t from information_schema.table_constraints tc join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name where tc.constraint_type = 'FOREIGN KEY' and ccu.table_name = $1 and tc.table_name <> $1`,
			[table],
		)
	).rows.map((r) => r.t);

async function apply(file: string) {
	await client.transaction(async (tx) => {
		for (const statement of cleanupStatements(file)) await tx.exec(statement);
	});
}

const sqlSteps = CLEANUP_STEPS.filter((d) => d.kind === "sql");
/** What each step removes: a table, or columns of one. */
const removes: Record<string, { table: string; columns?: string[] }> = {
	"item-legacy-links": { table: "item", columns: ["container_id", "task_id"] },
	task: { table: "task" },
	container: { table: "container" },
	"entity-link": { table: "entity_link" },
	"github-identity": { table: "github_identity" },
};

describe("cleanup SQL (gated)", () => {
	test("none of the files is in the journal, so the default run never applies them", () => {
		const journal = readFileSync(join(MIGRATIONS_DIR, "meta", "_journal.json"), "utf8");
		for (const def of sqlSteps) expect(journal).not.toContain(def.file!.replace(/\.sql$/, ""));
		expect(sqlSteps.map((d) => d.id)).toEqual(Object.keys(removes));
	});

	test("the migrated schema still has everything the steps would remove", async () => {
		const all = await tables();
		for (const { table, columns: cols } of Object.values(removes)) {
			expect(all).toContain(table);
			if (cols) expect(await columns(table)).toEqual(expect.arrayContaining(cols));
		}
	});

	// In order: each step expects the ones before it.
	for (const def of sqlSteps) {
		test(`${def.id}: removes only ${removes[def.id]!.columns ? `${removes[def.id]!.table}.${removes[def.id]!.columns!.join("/")}` : removes[def.id]!.table}`, async () => {
			const { table, columns: cols } = removes[def.id]!;
			const before = await tables();
			const dependents = cols ? [table] : await referencing(table);
			const keep = before.filter((t) => cols || t !== table);
			const rowsBefore = await counts(keep);
			const colsBefore = cols ? await columns(table) : [];

			await apply(def.file!);

			const after = await tables();
			expect(after).toEqual(keep);
			for (const t of dependents) expect(after).toContain(t);
			if (cols) expect(await columns(table)).toEqual(colsBefore.filter((c) => !cols.includes(c)));
			expect(await counts(keep)).toEqual(rowsBefore);
			// Idempotent: a second run (a retry after a lost answer) changes nothing and does not fail.
			await apply(def.file!);
			expect(await tables()).toEqual(keep);
		});
	}
});
