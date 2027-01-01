/**
 * The lossless audit (plan D, "Lossless audit"): an install as it was before the model change, every column of every
 * table filled (unicode, long bodies, deleted and archived rows, sparse rows of nulls, an orphan, an unreadable value),
 * upgraded the way an API start does it (the drizzle migrations, then the data jobs), with the pass cut halfway as a
 * crash would cut it. Afterwards:
 *
 *   - every table of 0146 is in `COVERAGE`, and nothing else is;
 *   - every row of every old table is still there, every column with the value it had, except `REWRITES`;
 *   - every job is done, none failed; a second pass changes nothing and adds no row;
 *   - `T-n`, `KEY-n`, task and container ids resolve to the item made from them;
 *   - a merged DM's messages keep their old DM and number in `legacy_archive`; an unreadable value is kept there too.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import type { Db } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { dataMigration } from "../../db/schema/index.ts";
import { createDeps } from "../../deps.ts";
import { loadEnv } from "../../env.ts";
import { resolveItem } from "../items/resolve.ts";
import { migrationCheck } from "./check.ts";
import { COVERAGE, REWRITES, TABLE_RENAMES } from "./coverage.ts";
import { DataMigrations, JOBS } from "./index.ts";
import type { MigrationJob } from "./registry.ts";
import { introspect, MODEL_CHANGE_TAG, migrateTo, seedEveryColumn, snapshot, type TableInfo } from "./testing/old-install.ts";

type Snapshot = Map<string, Map<string, Record<string, unknown>>>;

const client = new PGlite();
let old: Map<string, TableInfo>;
const before: Snapshot = new Map();
let deps: ReturnType<typeof createDeps>;
let db: Db;
const firstPass = { crashedAt: "", report: { done: 0, failed: 0, skipped: 0 } };

const q = async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows;

/** A copy of a seeded row under a new id, with some columns changed (an edge case the generic seed has not got). */
async function copyRow(table: string, fromId: string, changes: Record<string, unknown>): Promise<void> {
	const [row] = await q<{ j: Record<string, unknown> }>(`select to_jsonb(t) j from "${table}" t where id = $1`, [fromId]);
	await client.exec("set session_replication_role = replica");
	await client.query(`insert into "${table}" select * from jsonb_populate_record(null::"${table}", $1::jsonb)`, [JSON.stringify({ ...row!.j, ...changes })]);
	await client.exec("set session_replication_role = origin");
}

async function counts(): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	for (const t of (await introspect(client)).keys()) out.set(t, Number((await q<{ n: string }>(`select count(*) n from "${t}"`))[0]!.n));
	return out;
}

beforeAll(async () => {
	await migrateTo(client, MODEL_CHANGE_TAG);
	old = await introspect(client);
	await seedEveryColumn(client, old);
	const task0 = (await q<{ id: string }>(`select id from task order by id limit 1`))[0]!.id;
	const rule0 = (await q<{ id: string }>(`select id from crew_rule order by id limit 1`))[0]!.id;
	const ws0 = (await q<{ id: string }>(`select id from workspace order by id limit 1`))[0]!.id;
	const users = (await q<{ id: string }>(`select id from "user" order by id`)).map((u) => u.id);
	// An orphan: a task whose container is gone.
	await copyRow("task", task0, { id: "tsk_llorphan", container_id: "ctr_gone", number: 99 });
	// An unreadable value: crew rule agents of a shape no reader takes.
	await copyRow("crew_rule", rule0, { id: "crr_llunreadable", agent_ids: { nope: true } });
	// Two DMs between the same two people (one per workspace before; here twice in one): dm-merge folds the second
	// into the first, and its message gets a new number.
	for (const [id, at] of [["cnv_llfirst", "2025-05-01T00:00:00Z"], ["cnv_llsecond", "2025-06-01T00:00:00Z"]] as const) {
		await q(`insert into conversation (id, workspace_id, kind, created_by, created_at) values ($1, $2, 'dm', $3, $4)`, [id, ws0, users[0], at]);
		for (const u of users) await q(`insert into conversation_member (conversation_id, user_id, last_read_seq) values ($1, $2, 1)`, [id, u]);
		await q(`insert into conversation_message (id, conversation_id, seq, user_id, body, created_at) values ($1, $2, 1, $3, $4, $5)`, [`msg_${id.slice(4)}`, id, users[0], `hello ${id} ✓`, at]);
	}
	for (const t of old.values()) before.set(t.name, await snapshot(client, t.name, t.key));

	// The upgrade an API start runs: the schema first, then the data jobs in the background.
	await migrateTo(client, null);
	db = drizzle(client, { schema }) as unknown as Db;
	deps = createDeps(loadEnv({ NODE_ENV: "test" }), db);

	// A crash halfway: the pass runs the first half of the jobs, and the middle job dies after its first progress
	// report, leaving its row running with a lease that has run out (the process is gone).
	const middle = JOBS.findIndex((j) => j.name === "item-merge");
	firstPass.crashedAt = JOBS[middle]!.name;
	const crashing: MigrationJob = {
		...JOBS[middle]!,
		run: async (ctx) => {
			await JOBS[middle]!.run({
				...ctx,
				progress: async (done, total) => {
					await ctx.progress(done, total);
					throw new Error("crash");
				},
			});
			throw new Error("crash");
		},
	};
	firstPass.report = await new DataMigrations(deps, [...JOBS.slice(0, middle), crashing]).pass();
	await q(`update data_migration set state = 'running', lease_until = now() - interval '1 minute', lease_owner = 'gone' where name = $1 and state = 'failed'`, [firstPass.crashedAt]);

	// The next start: the whole pass, as `DataMigrations.start` runs it.
	await deps.dataMigrations.pass();
}, 600_000);

afterAll(async () => {
	deps?.chats.shutdown();
	await client.close();
});

describe("lossless upgrade", () => {
	test("the crash left work to resume", async () => {
		expect(firstPass.report.failed).toBeGreaterThan(0);
		const [row] = await db.select().from(dataMigration).where(eq(dataMigration.name, firstPass.crashedAt));
		expect(row!.state).toBe("done");
		expect(row!.attempt).toBeGreaterThan(1);
	});

	test("every table of the old install is accounted for, and only those", () => {
		expect(Object.keys(COVERAGE).sort()).toEqual([...old.keys()].sort());
		expect(old.size).toBe(147);
		for (const [table, c] of Object.entries(COVERAGE)) {
			if (c.how === "renamed") expect(TABLE_RENAMES[table]).toBe(c.to);
			if (c.job) expect([...JOBS.map((j) => j.name)]).toContain(c.job);
		}
	});

	test("every job is done and none failed", async () => {
		const rows = await db.select().from(dataMigration);
		expect(rows.filter((r) => r.state !== "done").map((r) => `${r.name} ${r.scopeId} ${r.state} ${r.error}`)).toEqual([]);
		expect(rows.length).toBeGreaterThan(JOBS.length);
	});

	test("every old row is there with every column as it was, except the listed rewrites", async () => {
		const now = await introspect(client);
		const lost: string[] = [];
		let columns = 0;
		let values = 0;
		for (const t of old.values()) {
			columns += t.columns.length;
			const name = TABLE_RENAMES[t.name] ?? t.name;
			const info = now.get(name);
			if (!info) {
				lost.push(`${t.name}: table gone`);
				continue;
			}
			for (const c of t.columns) if (!info.columns.some((x) => x.name === c.name)) lost.push(`${t.name}.${c.name}: column gone`);
			const after = await snapshot(client, name, t.key);
			const allowed = { ...REWRITES["*"], ...REWRITES[t.name] };
			for (const [k, row] of before.get(t.name)!) {
				const a = after.get(k);
				if (!a) {
					lost.push(`${t.name} ${k}: row gone`);
					continue;
				}
				for (const [c, v] of Object.entries(row)) {
					values++;
					if (c in allowed) continue;
					if (JSON.stringify(a[c]) !== JSON.stringify(v)) lost.push(`${t.name}.${c} ${k.slice(0, 40)}: ${JSON.stringify(v)?.slice(0, 60)} -> ${JSON.stringify(a[c])?.slice(0, 60)}`);
				}
			}
		}
		expect(lost).toEqual([]);
		expect(columns).toBe(1744);
		expect(values).toBeGreaterThan(3000);
	});

	test("old ids and numbers resolve to the items made from them", async () => {
		const tasks = await q<{ id: string; number: number; container_id: string | null; ws: string; org: string; key: string }>(
			`select t.id, t.number, t.container_id, t.workspace_id ws, p.org_id org, p.key from task t join project p on p.id = t.workspace_id`,
		);
		expect(tasks.length).toBe(3);
		for (const t of tasks) {
			const byId = await resolveItem(db, t.org, t.id);
			expect(byId?.number).toBe(t.number);
			expect((await resolveItem(db, t.org, `T-${t.number}`, t.ws))?.id).toBe(byId!.id);
			expect((await resolveItem(db, t.org, `${t.key}-${t.number}`))?.id).toBe(byId!.id);
		}
		for (const c of await q<{ id: string; org: string }>(`select c.id, p.org_id org from container c join project p on p.id = c.workspace_id`)) {
			expect(await resolveItem(db, c.org, c.id)).not.toBeNull();
		}
		// The orphan task is an item of its own.
		const orphan = tasks.find((t) => t.id === "tsk_llorphan")!;
		expect((await resolveItem(db, orphan.org, orphan.id))?.number).toBe(99);
	});

	test("what a job moved or could not read is kept in legacy_archive", async () => {
		const unreadable = await q<{ data: { value: unknown } }>(`select data from legacy_archive where table_name = 'crew_rule.agent_ids' and row_id = 'crr_llunreadable'`);
		expect(unreadable.map((r) => r.data.value)).toEqual([{ nope: true }]);
		const [moved] = await q<{ conversation_id: string }>(`select conversation_id from conversation_message where id = 'msg_llsecond'`);
		const origin = await q<{ data: { conversationId: string; seq: number } }>(`select data from legacy_archive where table_name = 'conversation_message.origin' and row_id = 'msg_llsecond'`);
		if (moved!.conversation_id !== "cnv_llsecond") expect(origin.map((r) => [r.data.conversationId, r.data.seq])).toEqual([["cnv_llsecond", 1]]);
		const dupes = await q<{ n: string }>(`select count(*) n from (select table_name, row_id from legacy_archive group by 1, 2 having count(*) > 1) d`);
		expect(Number(dupes[0]!.n)).toBe(0);
	});

	test("the check lists every old table and what could not be placed, all kept", async () => {
		const check = await migrationCheck(deps);
		expect(check.tables.map((t) => t.table)).toEqual(Object.keys(COVERAGE).sort());
		expect(check.tables.filter((t) => t.pending)).toEqual([]);
		expect(check.rowsToMove).toBeGreaterThan(0);
		expect(check.unplaced).toContainEqual(expect.objectContaining({ what: "crew_rule.agent_ids", rowId: "crr_llunreadable", kept: true }));
		expect(check.unplaced).toContainEqual(expect.objectContaining({ what: "task", rowId: "tsk_llorphan" }));
		expect(check.unplaced.filter((u) => !u.kept)).toEqual([]);
	});

	test("a second pass does nothing and adds no row", async () => {
		const first = await counts();
		const again = await deps.dataMigrations.pass();
		expect(again).toEqual({ done: 0, failed: 0, skipped: again.skipped });
		expect(await counts()).toEqual(first);
	});
});

