/**
 * The Runs page's period (`since`/`until`): compared with an expression, so the values must be ones postgres-js takes.
 * PGlite accepts a `Date` there; run with `TEST_DATABASE_URL` (`bun run test:postgres`) to see what production sees.
 */
import { expect, test } from "bun:test";
import type { RunKpis, RunList } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { agentAccount, chat, chatMessage, object } from "../db/schema/index.ts";
import { run } from "../db/schema/runs.ts";
import { setFeature } from "../lib/feature-switch.ts";
import { reportTurnRun } from "../lib/runs/chat-turns.ts";
import { reportRun } from "../lib/runs/ingest.ts";
import { createTestApp } from "../testing/harness.ts";

test("runs and their KPIs answer for a period", async () => {
	const t = await createTestApp();
	try {
		const owner = await t.signUp("runs@example.com");
		const org = await t.createOrg(owner, "Runs");
		const project = await t.addWorkspace(org, owner);
		const period = "since=2026-12-03T07:10:11.120Z&until=2027-01-02T07:10:11.120Z";
		for (const path of ["runs", "runs/kpis"]) expect((await owner.get(`/v1/orgs/${org}/${path}?${period}&project=${project}`)).status).toBe(200);
		// Photos is off until a project uses it.
		await setFeature(t.deps.db, { orgId: org, feature: "photos", enabled: true, by: null });
		expect((await owner.get(`/v1/projects/${project}/photos?before=1767337811120.pho_x`)).status).toBe(200);

		// One answer holds every kind's numbers; an agent's run names its chat and the doc the chat was started from.
		const at = (day: number) => new Date(Date.UTC(2026, 11, day, 12));
		await t.deps.db.insert(object).values({ orgId: org, projectId: project, kind: "doc", refId: "doc_plan0001", title: "Plan" });
		const [row] = await t.deps.db.insert(chat).values({ workspaceId: project, docId: "doc_plan0001" }).returning();
		const ran = (sourceTable: string, sourceId: string, kind: "agent" | "test", status: "succeeded" | "failed", day: number) =>
			reportRun(t.deps, { sourceTable, sourceId, kind, projectId: project, status, title: kind, startedAt: at(day), endedAt: new Date(at(day).getTime() + 1000) }, { quiet: true });
		await ran("chat_turn", `${row!.id}:trn_1`, "agent", "succeeded", 20);
		await ran("chat_turn", `${row!.id}:trn_2`, "agent", "failed", 21);
		await ran("test_run", "tst_1", "test", "succeeded", 21);

		// A turn is called by its chat, here by the chat's first words, and keeps the machine and whose agent it was.
		const runnerId = await t.addRunner(org);
		const [account] = await t.deps.db.insert(agentAccount).values({ userId: owner.id, provider: "codex", label: "Codex" }).returning();
		const [talk] = await t.deps.db.insert(chat).values({ workspaceId: project }).returning();
		await t.deps.db.insert(chatMessage).values({ chatId: talk!.id, seq: 1, role: "user", text: "Find the slow query\nand fix it" });
		await reportTurnRun(t.deps, { turnId: "trn_3", userId: owner.id, startedAt: Date.now() - 5000, chat: talk!, agent: { accountId: account!.id }, runnerId }, "succeeded");
		const turn = ((await (await owner.get(`/v1/orgs/${org}/runs?kind=agent&limit=1`)).json()) as RunList).runs[0]!;
		expect(turn).toMatchObject({ chatId: talk!.id, machineId: runnerId, agentProvider: "codex" });
		expect(turn.title).toStartWith("Find the slow query");
		// A row written before turns had names gets one when it is read.
		await t.deps.db.update(run).set({ title: "Agent turn" }).where(eq(run.id, turn.id));
		expect(((await (await owner.get(`/v1/orgs/${org}/runs?kind=agent&limit=1`)).json()) as RunList).runs[0]!.title).toBe(turn.title);
		const { runs } = (await (await owner.get(`/v1/orgs/${org}/runs?${period}`)).json()) as RunList;
		expect(runs.map((r) => [r.kind, r.chatId, r.about])).toEqual([
			["test", null, null],
			["agent", row!.id, { kind: "doc", id: "doc_plan0001", key: null, title: "Plan" }],
			["agent", row!.id, { kind: "doc", id: "doc_plan0001", key: null, title: "Plan" }],
		]);
		const kpis = (await (await owner.get(`/v1/orgs/${org}/runs/kpis?${period}`)).json()) as RunKpis;
		expect(kpis.current.total).toBe(3);
		expect(Object.fromEntries(kpis.kinds.map((k) => [k.kind, [k.current.total, k.current.failed, k.series.reduce((n, d) => n + d.runs, 0)]]))).toEqual({ agent: [2, 1, 2], test: [1, 0, 1] });
	} finally {
		await t.close();
	}
}, 60_000);
