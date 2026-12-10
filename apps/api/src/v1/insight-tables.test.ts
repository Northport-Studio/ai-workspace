/**
 * `yard insight tables` and `yard insight add` on a database whose tables were never read: an agent reads them from
 * the box itself (no person has to press "Read tables" first), sees names and types but no value, and a table a person
 * turned off for agents is only counted.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { InsightSource } from "@yard/shared/contract";
import { BoxCliOp } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { insightSource } from "../db/schema/index.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { RequestError } from "@yard/shared";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
let reads = 0;

/** `yard insight …` from the workspace's box, in an agent turn. */
async function box(request: Record<string, unknown>) {
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (op: Record<string, unknown>) => (cli as any).run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse(op) });
	try {
		let data = await run(request);
		// A slow answer is `pending` with a job, asked again as the CLI does.
		while (data?.pending) {
			await Bun.sleep(10);
			data = await run({ ...request, job: data.job });
		}
		// biome-ignore lint/suspicious/noExplicitAny: the answer's shape differs per op
		return { ok: true, data } as { ok: boolean; data?: any; error?: { code: string } };
	} catch (err) {
		if (err instanceof RequestError) return { ok: false, error: { code: err.code } };
		throw err;
	}
}

const connect = (name: string) => json<InsightSource>(alex.post(`/v1/workspaces/${wsId}/insights/sources`, { name, url: `postgres://reader:pw@db.northport.dev:5432/${name.toLowerCase()}` }));

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { slug: "gym", name: "Gym", runnerId });

	fakeRunner(t, runnerId, (method, params: Record<string, unknown>) => {
		if (method === "insight.query" && params.mode === "introspect") {
			reads++;
			return {
				tables: [
					{ schema: "public", name: "members", columns: [{ name: "id", type: "uuid", nullable: false }, { name: "email", type: "text", nullable: false }, { name: "joined_at", type: "timestamp with time zone", nullable: false }] },
					{ schema: "public", name: "check_ins", columns: [{ name: "member_id", type: "uuid", nullable: false }, { name: "at", type: "timestamp with time zone", nullable: false }] },
				],
			};
		}
		throw new Error(`the stand-in runner has no ${method}`);
	});
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("yard insight tables", () => {
	test("with no database connected it says a person connects one", async () => {
		expect(await box({ op: "insights.tables" })).toMatchObject({ ok: false, error: { code: "no_source" } });
	});

	test("reads the tables of a database that was never read, and only once", async () => {
		const source = await connect("GymTrack");
		expect(source.introspectedAt).toBeNull();
		const first = await box({ op: "insights.tables" });
		expect(first.ok).toBe(true);
		expect(first.data).toMatchObject({ source: { name: "GymTrack" }, read: true, hidden: 0 });
		expect(first.data.tables.map((x: { name: string }) => x.name)).toEqual(["members", "check_ins"]);
		const members = first.data.tables[0];
		expect(members.columns.find((c: { name: string }) => c.name === "email")).toMatchObject({ type: "text", access: "people" });
		expect(members.columns.find((c: { name: string }) => c.name === "joined_at")).toMatchObject({ access: "ai" });
		expect(reads).toBe(1);

		const again = await box({ op: "insights.tables", source: "GymTrack" });
		expect(again.data).toMatchObject({ read: false });
		expect(reads).toBe(1);
		expect((await box({ op: "insights.tables", refresh: true })).data).toMatchObject({ read: true });
		expect(reads).toBe(2);
	});

	test("a table turned off for agents is counted, not listed", async () => {
		const [row] = await t.deps.db.select().from(insightSource).where(eq(insightSource.workspaceId, wsId));
		await t.deps.db.update(insightSource).set({ tableStructure: row!.tableStructure.map((x) => (x.name === "check_ins" ? { ...x, visible: false } : x)) }).where(eq(insightSource.id, row!.id));
		const out = await box({ op: "insights.tables" });
		expect(out.data.hidden).toBe(1);
		expect(JSON.stringify(out.data.tables)).not.toContain("check_ins");
	});

	test("with two databases it asks which one", async () => {
		await connect("Billing");
		for (const source of [undefined, "Nope"]) expect(await box({ op: "insights.tables", source })).toMatchObject({ ok: false, error: { code: "source_not_found" } });
	});
});

describe("yard insight add", () => {
	test("on a database whose tables were never read, reads them first and adds the stat", async () => {
		const before = reads;
		const out = await box({ op: "insights.add", question: "How many members joined each week?", source: "Billing", viz: "line" });
		expect(out.ok).toBe(true);
		expect(out.data).toMatchObject({ source: "Billing", tablesRead: 2 });
		expect(out.data.blockId).toBeString();
		expect(reads).toBe(before + 1);
		const [billing] = await t.deps.db.select().from(insightSource).where(eq(insightSource.name, "Billing"));
		expect(billing!.introspectedAt).not.toBeNull();
	});

	test("on a database already read, does not read it again", async () => {
		const before = reads;
		const out = await box({ op: "insights.add", question: "Check-ins per day", source: "GymTrack" });
		expect(out.ok).toBe(true);
		expect(out.data.tablesRead).toBeUndefined();
		expect(reads).toBe(before);
	});
});
