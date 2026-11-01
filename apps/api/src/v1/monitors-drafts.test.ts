/**
 * Draft monitors, the workspace merge and linked files (docs/monitors.md → Drafts, Linked files).
 *
 * A monitor made by hand runs at once. One an agent drafts in the workspace (`yard … --draft`) or makes in a project is a
 * draft: it is never scheduled, never alerts, has no ping or webhook URL, and says which values a person still has
 * to give. A secret given there is sealed and appears nowhere else. Turning on, the merge of a project's monitors,
 * the refusal to close a project that still has some, running by hand without moving the schedule, and files that
 * changed without touching the monitor's status are all covered here against a stand-in runner.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, isMonitorBlock, isThinEdge, monitorIdOf, readBlocks, readEdges } from "@yard/shared/canvas";
import type { ContainerOutputs, CronMonitor, Flow, FlowListItem, FlowRunDetail, MergeOutputsResult, MonitorEnvironment, MonitorSourceList, MonitorsWaiting } from "@yard/shared/contract";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasSheet, chatMessage, container, cronMonitor, flow, flowRun, monitorAlert, monitorEnvironment, monitorEnvVar, monitorSource, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { describeMonitors } from "../lib/monitors/context.ts";
import { envSecretName } from "../lib/monitors/environments.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const SECRET = "sk-live-7f3a9c2e-needs-you";
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

/** Files the API wrote through the runner, by path. */
const written = new Map<string, string>();
let t: TestApp;
let alex: TestUser;
let orgId: string;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
let apiRepo: string;
let projectId: string;
let sheetId: string;
const docs = new Map<string, Y.Doc>();
/** What the stand-in runner says each file is: `<repo>:<path>` → blob (null: not there) and the last commit. */
const files = new Map<string, { blob: string | null; commit?: { sha: string; author: string; at: string } }>();
/** How the next flow run ends, and what the runner was sent for it. */
let nextRun: "passed" | "failed" = "passed";
const runCalls: { env: Record<string, string>; secretNames: string[] }[] = [];
const logged: string[] = [];

type Answer = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; error: string };
/** `yard …` from the workspace's box (`project` null) or a project's, in an agent turn. */
function box(project: string | null, request: Record<string, unknown>): Promise<Answer> {
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: project, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: project, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}
const data = <T>(answer: Answer): T => {
	if (!answer.ok) throw new Error(`${answer.code}: ${answer.error}`);
	return answer.data as T;
};
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const step = (url: string, headers: Record<string, string> = {}) => ({ id: "s1", name: "Health", method: "GET", url, headers });
const flowOf = async (id: string) => json<Flow>(await alex.get(`/v1/monitors/flows/${id}`));
const rowOf = async (id: string) => (await t.deps.db.select().from(flow).where(eq(flow.id, id)))[0]!;
const blocksOf = (docId: string) => readBlocks(docs.get(docId) ?? new Y.Doc());

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.23.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	for (const slug of ["api", "web"]) {
		const [row] = await db.insert(repo).values({ orgId, slug, fullName: `northport/${slug}`, cloneUrl: `https://github.com/northport/${slug}.git` }).returning();
		await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: row!.id, status: "ready", head: "1111111" });
		if (slug === "api") apiRepo = row!.id;
	}
	const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Monitoring", createdBy: alex.id }).returning();
	sheetId = sheet!.id;
	const [project] = await db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id }).returning();
	projectId = project!.id;
	for (const [key, blob] of Object.entries({ "api:src/checkout.ts": "a1", "api:.env.example": "b1", "api:openapi.yaml": "c1", "web:src/api.ts": "d1", "api:src/menu.ts": "e1" })) files.set(key, { blob });

	// The runner: canvas documents in memory, flow runs that end as `nextRun` says, and blobs from `files`.
	const { links } = t.deps;
	links.isOnline = () => true;
	links.version = () => "0.23.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		if (method === "monitor.run") {
			runCalls.push({ env: params.env as Record<string, string>, secretNames: params.secretNames as string[] });
			return { status: nextRun, startedAt: new Date().toISOString(), durationMs: 1200, steps: [{ index: 0, stepId: "s1", name: "Health", method: "GET", url: "https://shop.example/health", status: nextRun, statusCode: nextRun === "passed" ? 200 : 500, responseTimeMs: 40, responseBody: null, responseHeaders: null, responseContentType: null, assertionResults: [], logOutput: [], error: null }] };
		}
		if (method === "repo.blobs") {
			const p = params as { slug: string; paths: { path: string; known?: string | null }[] };
			return { head: "2222222", files: p.paths.map((item) => {
				const file = files.get(`${p.slug}:${item.path}`) ?? { blob: null };
				return { path: item.path, blob: file.blob, commit: item.known !== undefined && item.known !== file.blob ? (file.commit ?? null) : null };
			}) };
		}
		if (method === "container.close") return { ok: true };
		// What the API writes for the agent to read (a monitor's file of the turn's context).
		if (method === "fs.write") {
			written.set(params.path as string, params.content as string);
			return { size: String(params.content).length };
		}
		throw new Error(`the stand-in runner has no ${method}`);
	}) as typeof links.call;
	t.deps.rooms.edit = async (docId, _runnerId, change) => {
		const doc = docs.get(docId) ?? new Y.Doc();
		docs.set(docId, doc);
		let result!: ReturnType<typeof change>;
		doc.transact(() => {
			result = change(doc);
		});
		return result;
	};
	t.deps.rooms.drop = () => {};
	cli = new BoxCli(t.deps);
	// Everything the API logs from here on is kept, to look for the secret in.
	for (const level of ["log", "error", "warn", "info"] as const) {
		const original = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			logged.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
			original(...args);
		};
	}
});
afterAll(() => t.close());

const ids = { hand: "", draft: "", env: "", cron: "", handCron: "" };

describe("made by hand", () => {
	test("a flow, a cron monitor and an environment made through the routes are live at once, with their URLs", async () => {
		const made = await json<Flow>(await alex.post(`/v1/workspaces/${wsId}/monitors/flows`, { name: "Storefront", steps: [step("https://shop.example/health")], schedule: "5m", active: true, alerts: { failThreshold: 1 } }));
		ids.hand = made.id;
		expect(made.liveAt).not.toBeNull();
		expect(made).toMatchObject({ active: true, missing: [], ready: true, containerId: null, docId: null });
		expect(made.webhookToken).toBeTruthy();
		expect(made.nextRunAt).not.toBeNull();
		const cron = await json<CronMonitor>(await alex.post(`/v1/workspaces/${wsId}/monitors/cron`, { name: "Nightly export", schedule: "0 3 * * *" }));
		ids.handCron = cron.id;
		expect(cron.liveAt).not.toBeNull();
		expect(cron.pingUrl).toContain("/v1/ping/");
		expect(cron).toMatchObject({ lastPingAt: null, lastDurationMs: null });
		const env = await json<MonitorEnvironment>(await alex.post(`/v1/workspaces/${wsId}/monitors/environments`, { name: "production" }));
		expect(env.liveAt).not.toBeNull();
		expect(env.isDefault).toBe(true);
	});

	test("a cron monitor says when its job last ran and how long it took", async () => {
		const cron = await json<CronMonitor>(await alex.get(`/v1/monitors/cron/${ids.handCron}`));
		expect((await t.request(`/v1/ping/${cron.pingToken}`, { method: "POST", json: { durationMs: 120_000 } })).status).toBe(200);
		const after = await json<CronMonitor>(await alex.get(`/v1/monitors/cron/${ids.handCron}`));
		expect(after.lastPingAt).not.toBeNull();
		expect(after.lastDurationMs).toBe(120_000);
	});
});

describe("drafts in the workspace", () => {
	test("yard env set --create --draft makes a draft environment; its secret is named, never written", async () => {
		const made = data<{ id: string; draft: boolean; empty: boolean }>(await box(null, { op: "monitors.env.set", environment: "staging", name: "HOST", value: "https://staging.shop.example", create: true, draft: true, sources: [{ repo: "api", path: ".env.example" }] }));
		ids.env = made.id;
		expect(made).toMatchObject({ draft: true, empty: false });
		// The agent sends a value for the secret all the same: it is dropped.
		const secret = data<{ empty: boolean; secret: boolean }>(await box(null, { op: "monitors.env.set", environment: "staging", name: "TOKEN", value: "a-guess", secret: true }));
		expect(secret).toMatchObject({ empty: true, secret: true });
		const [stored] = await t.deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.name, "TOKEN"));
		expect(stored).toMatchObject({ secret: true, value: null, empty: true });
		expect(await t.deps.secrets.get("org", orgId, envSecretName(stored!.id))).toBeNull();
		const env = await json<MonitorEnvironment>(await alex.get(`/v1/monitors/environments/${ids.env}`));
		// Not the default, although production is the only other one: a draft changes nothing the workspace runs.
		expect(env).toMatchObject({ liveAt: null, isDefault: false, missing: ["TOKEN"], ready: false, docId: docIds.workspace(wsId) });
		expect(env.sources.map((s) => [s.repo, s.path, s.linkedBlob, s.changed])).toEqual([["api", ".env.example", "b1", false]]);
		expect((await alex.post(`/v1/monitors/environments/${ids.env}/turn-on`)).status).toBe(409);
	});

	test("yard flow create --draft puts a draft on the tab, connected to the repositories it was written from", async () => {
		const made = data<{ flow: Flow; draft: boolean }>(
			await box(null, { op: "monitors.flows.create", flow: { name: "Checkout", steps: [step("{{env.HOST}}/checkout", { authorization: "Bearer {{env.TOKEN}}" })], schedule: "1m", active: true, environmentId: "staging" }, draft: true, sources: [{ repo: "api", path: "src/checkout.ts" }, { repo: "web", path: "src/api.ts" }] }),
		);
		ids.draft = made.flow.id;
		expect(made.draft).toBe(true);
		expect(made.flow).toMatchObject({ liveAt: null, active: false, nextRunAt: null, webhookToken: null, missing: ["TOKEN"], ready: false, containerId: null, docId: docIds.workspace(wsId), changedCount: 0 });
		expect(made.flow.sources.map((s) => `${s.repo}:${s.path}=${s.linkedBlob}`)).toEqual(["api:src/checkout.ts=a1", "web:src/api.ts=d1"]);
		const cron = data<{ monitor: CronMonitor; draft: boolean }>(await box(null, { op: "monitors.cron.create", monitor: { name: "Reindex", schedule: "*/10 * * * *" }, draft: true, sources: [{ repo: "api", path: "src/checkout.ts" }] }));
		ids.cron = cron.monitor.id;
		expect(cron.monitor).toMatchObject({ liveAt: null, pingToken: null, pingUrl: null, ready: true, nextExpectedAt: null });

		const doc = docs.get(docIds.workspace(wsId))!;
		const blocks = readBlocks(doc);
		const block = blocks.find((b) => isMonitorBlock(b) && monitorIdOf(b) === ids.draft)!;
		expect(block.type).toBe("flow");
		// Both repositories got a block (the tab had none), and the connector runs from the monitor to each: a thin line.
		const repoBlocks = blocks.filter((b) => b.type === "repo");
		expect(repoBlocks.map((b) => b.type === "repo" && b.slug).sort()).toEqual(["api", "web"]);
		const edges = readEdges(doc).filter((e) => e.from === block.id);
		expect(edges.map((e) => e.to).sort()).toEqual(repoBlocks.map((b) => b.id).sort());
		expect(isThinEdge(block, repoBlocks[0])).toBe(true);
		expect(isThinEdge(repoBlocks[0], block)).toBe(false);
		// A file that is not in a repository of this workspace cannot be linked.
		expect(await box(null, { op: "monitors.cron.create", monitor: { name: "X", schedule: "0 3 * * *" }, draft: true, sources: [{ repo: "nope", path: "a.ts" }] })).toMatchObject({ ok: false, code: "repo_not_found" });
	});

	test("a draft is not scheduled, has no URL, cannot be switched on by a patch, and refuses to run or turn on while a value is missing", async () => {
		const row = await rowOf(ids.draft);
		// Even with a next run forced into the past, the scheduler leaves it alone.
		await t.deps.db.update(flow).set({ active: true, nextRunAt: new Date(Date.now() - 60_000) }).where(eq(flow.id, ids.draft));
		await Promise.all(await t.deps.monitors.flows.tick(new Date(Date.now() + 3600_000)));
		expect(await t.deps.db.select().from(flowRun).where(eq(flowRun.flowId, ids.draft))).toHaveLength(0);
		await t.deps.db.update(flow).set({ active: false, nextRunAt: null }).where(eq(flow.id, ids.draft));
		// Its tokens exist in the database but answer like ones that do not.
		expect((await t.request(`/v1/hooks/flows/${row.webhookToken}`, { method: "POST" })).status).toBe(404);
		const [cron] = await t.deps.db.select().from(cronMonitor).where(eq(cronMonitor.id, ids.cron));
		expect((await t.request(`/v1/ping/${cron!.pingToken}`, { method: "POST" })).status).toBe(404);
		const patched = await json<Flow>(await alex.patch(`/v1/monitors/flows/${ids.draft}`, { active: true }));
		expect(patched).toMatchObject({ active: false, nextRunAt: null, liveAt: null });
		for (const path of ["turn-on", "run"]) {
			const res = await alex.post(`/v1/monitors/flows/${ids.draft}/${path}`, {});
			expect(res.status).toBe(409);
			const body = await json<{ code: string; error: string }>(res);
			expect(body.code).toBe("missing_values");
			expect(body.error).toContain("TOKEN");
			expect(body.error).not.toContain("HOST");
		}
		expect(await box(null, { op: "monitors.flows.run", id: ids.draft })).toMatchObject({ ok: false, code: "missing_values" });
	});

	test("the Monitors page data: the drafts of each document with how many are ready", async () => {
		const waiting = await json<MonitorsWaiting>(await alex.get(`/v1/workspaces/${wsId}/monitors/waiting`));
		expect(waiting.sheets).toEqual([{ sheetId: null, docId: docIds.workspace(wsId), name: "Docs", count: 3, ready: 1 }]);
		expect(waiting).toMatchObject({ projects: [], count: 3 });
		// "Turn on N ready" turns on only the ready one; the others wait.
		const some = await json<{ turnedOn: { id: string }[]; waiting: { id: string; missing: string[] }[] }>(await alex.post(`/v1/workspaces/${wsId}/monitors/turn-on`, { sheetId: null }));
		expect(some.turnedOn.map((m) => m.id)).toEqual([ids.cron]);
		expect(some.waiting.map((m) => [m.id, m.missing])).toEqual([[ids.env, ["TOKEN"]], [ids.draft, ["TOKEN"]]]);
		const cron = await json<CronMonitor>(await alex.get(`/v1/monitors/cron/${ids.cron}`));
		expect(cron.liveAt).not.toBeNull();
		expect(cron.pingUrl).toContain("/v1/ping/");
		expect((await t.request(`/v1/ping/${cron.pingToken}`, { method: "POST" })).status).toBe(200);
	});

	test("Needs you: a secret given there is sealed, makes the draft ready, and is in no response, chat message or log", async () => {
		const answers: string[] = [];
		const put = await alex.put(`/v1/monitors/environments/${ids.env}/vars/TOKEN`, { value: SECRET, secret: true });
		expect(put.status).toBe(200);
		answers.push(await put.text());
		const [stored] = await t.deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.name, "TOKEN"));
		expect(stored).toMatchObject({ secret: true, value: null, empty: false });
		expect(await t.deps.secrets.get("org", orgId, envSecretName(stored!.id))).toBe(SECRET);
		expect(await flowOf(ids.draft)).toMatchObject({ missing: [], ready: true, liveAt: null });

		// "Save and run once": the draft runs, the runner is handed the secret (and told to mask it), and a failure alerts nobody.
		nextRun = "failed";
		const res = await alex.post(`/v1/monitors/flows/${ids.draft}/run`, {});
		expect(res.status).toBe(200);
		answers.push(await res.text());
		expect(runCalls.at(-1)).toEqual({ env: { HOST: "https://staging.shop.example", TOKEN: SECRET }, secretNames: ["TOKEN"] });
		expect(await t.deps.db.select().from(monitorAlert).where(eq(monitorAlert.monitorId, ids.draft))).toHaveLength(0);
		expect((await rowOf(ids.draft)).alertState).toMatchObject({ failStreak: 0, alerting: false });
		const after = await flowOf(ids.draft);
		expect(after.lastRun).toMatchObject({ status: "failed", durationMs: 1200, triggeredBy: "manual" });
		expect(after.liveAt).toBeNull();

		for (const path of [`/v1/monitors/flows/${ids.draft}`, `/v1/monitors/environments/${ids.env}`, `/v1/workspaces/${wsId}/monitors/environments`, `/v1/workspaces/${wsId}/monitors/flows`, `/v1/workspaces/${wsId}/monitors/waiting`, `/v1/monitors/flows/${ids.draft}/runs`]) answers.push(await (await alex.get(path)).text());
		answers.push(JSON.stringify(await box(null, { op: "monitors.env.list" })), JSON.stringify(await box(null, { op: "monitors.flows.show", id: ids.draft })));
		answers.push(JSON.stringify(await t.deps.db.select().from(chatMessage)));
		expect(answers.join("\n")).not.toContain(SECRET);
		expect(logged.join("\n")).not.toContain(SECRET);
	});

	test("Turn on makes the ready drafts live: scheduled from now, with their URLs", async () => {
		const turned = await json<{ turnedOn: { kind: string; id: string }[]; waiting: unknown[] }>(await alex.post(`/v1/workspaces/${wsId}/monitors/turn-on`, { sheetId: null }));
		expect(turned.turnedOn.map((m) => [m.kind, m.id])).toEqual([["environment", ids.env], ["flow", ids.draft]]);
		expect(turned.waiting).toEqual([]);
		const live = await flowOf(ids.draft);
		expect(live.liveAt).not.toBeNull();
		expect(live).toMatchObject({ active: true, missing: [], docId: docIds.workspace(wsId) });
		expect(live.webhookToken).toBeTruthy();
		expect(new Date(live.nextRunAt!).getTime()).toBeGreaterThan(Date.now());
		// It is among the workspace's running flows, and nothing waits any more.
		const list = await json<{ flows: FlowListItem[] }>(await alex.get(`/v1/workspaces/${wsId}/monitors/flows`));
		expect(list.flows.filter((f) => f.liveAt && f.active).map((f) => f.name).sort()).toEqual(["Checkout", "Storefront"]);
		expect((await json<MonitorsWaiting>(await alex.get(`/v1/workspaces/${wsId}/monitors/waiting`))).count).toBe(0);
		// Turning on again changes nothing.
		expect((await json<Flow>(await alex.post(`/v1/monitors/flows/${ids.draft}/turn-on`))).liveAt).toBe(live.liveAt);
	});
});

describe("running by hand", () => {
	test("a run by hand of a live flow counts like a scheduled one and leaves the schedule where it was; a paused flow runs too", async () => {
		const before = await rowOf(ids.hand);
		nextRun = "failed";
		const run = await json<FlowRunDetail>(await alex.post(`/v1/monitors/flows/${ids.hand}/run`, {}));
		expect(run).toMatchObject({ status: "failed", triggeredBy: "manual" });
		const after = await rowOf(ids.hand);
		expect(after.nextRunAt!.getTime()).toBe(before.nextRunAt!.getTime());
		// Its threshold is one failure: the run by hand alerted, as a scheduled one would.
		expect((await t.deps.db.select().from(monitorAlert).where(eq(monitorAlert.monitorId, ids.hand))).map((a) => a.event)).toEqual(["failing"]);
		expect((await flowOf(ids.hand)).lastRun).toMatchObject({ id: run.id, durationMs: 1200 });

		const paused = await json<Flow>(await alex.patch(`/v1/monitors/flows/${ids.hand}`, { active: false }));
		expect(paused).toMatchObject({ active: false, nextRunAt: null });
		nextRun = "passed";
		expect(await json<FlowRunDetail>(await alex.post(`/v1/monitors/flows/${ids.hand}/run`, {}))).toMatchObject({ status: "passed" });
		expect((await rowOf(ids.hand)).nextRunAt).toBeNull();
	});

	test("the list says since when a flow fails and for how many runs; a run with another environment is a try-out that changes neither", async () => {
		const listed = async () => (await json<{ flows: FlowListItem[] }>(await alex.get(`/v1/workspaces/${wsId}/monitors/flows`))).flows.find((f) => f.id === ids.hand)!;
		expect(await listed()).toMatchObject({ health: "passing", failStreak: 0, failingSince: null });
		nextRun = "failed";
		const first = await json<FlowRunDetail>(await alex.post(`/v1/monitors/flows/${ids.hand}/run`, {}));
		const second = await json<FlowRunDetail>(await alex.post(`/v1/monitors/flows/${ids.hand}/run`, {}));
		expect(await listed()).toMatchObject({ health: "failing", failStreak: 2, failingSince: first.startedAt, lastRun: { id: second.id, failedStep: 0 } });

		// "Run with staging": the run is recorded with that environment, and the flow keeps its own.
		const stored = (await rowOf(ids.hand)).environmentId;
		const staging = await json<MonitorEnvironment>(await alex.post(`/v1/workspaces/${wsId}/monitors/environments`, { name: "staging-tryout" }));
		const alertsBefore = (await t.deps.db.select().from(monitorAlert).where(eq(monitorAlert.monitorId, ids.hand))).length;
		nextRun = "passed";
		const tryOut = await json<FlowRunDetail>(await alex.post(`/v1/monitors/flows/${ids.hand}/run`, { environmentId: staging.id }));
		expect(tryOut).toMatchObject({ status: "passed", environmentId: staging.id });
		expect((await rowOf(ids.hand)).environmentId).toBe(stored);
		expect(await listed()).toMatchObject({ health: "failing", failStreak: 2, failingSince: first.startedAt, lastRun: { id: second.id } });
		expect((await t.deps.db.select().from(monitorAlert).where(eq(monitorAlert.monitorId, ids.hand))).length).toBe(alertsBefore);

		// A run in its own environment that passes ends the streak.
		expect(await json<FlowRunDetail>(await alex.post(`/v1/monitors/flows/${ids.hand}/run`, {}))).toMatchObject({ status: "passed" });
		expect(await listed()).toMatchObject({ health: "passing", failStreak: 0, failingSince: null });
		await alex.delete(`/v1/monitors/environments/${staging.id}`);
	});
});

describe("linked files", () => {
	test("a file is linked and unlinked by hand; a path outside the repository is refused", async () => {
		const added = await json<MonitorSourceList>(await alex.post(`/v1/monitors/flows/${ids.draft}/sources`, { repoId: apiRepo, path: "openapi.yaml" }));
		expect(added.note).toBeNull();
		expect(added.sources.map((s) => `${s.repo}:${s.path}`)).toEqual(["api:openapi.yaml", "api:src/checkout.ts", "web:src/api.ts"]);
		expect(added.sources[0]).toMatchObject({ linkedBlob: "c1", currentBlob: "c1", changed: false });
		expect((await alex.post(`/v1/monitors/flows/${ids.draft}/sources`, { repoId: apiRepo, path: "../../etc/passwd" })).status).toBe(400);
		expect((await alex.post(`/v1/monitors/flows/${ids.draft}/sources`, { repoId: "repo_none", path: "a.ts" })).status).toBe(404);
		const removed = await json<MonitorSourceList>(await alex.delete(`/v1/monitors/sources/${added.sources[0]!.id}`));
		expect(removed.sources.map((s) => s.path)).toEqual(["src/checkout.ts", "src/api.ts"]);
	});

	test("after a fetch a changed file is a notice with who changed it, and nothing else about the flow moves", async () => {
		const before = await rowOf(ids.draft);
		const alertsBefore = (await t.deps.db.select().from(monitorAlert)).length;
		const healthBefore = (await flowOf(ids.draft)).health;
		files.set("api:src/checkout.ts", { blob: "a2", commit: { sha: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", author: "Hannah Lee", at: "2026-03-09T09:30:00+01:00" } });
		// The fetch brought new commits: the workspace's copy of the repository has a new head.
		const [apiRow] = await t.deps.db.select().from(repo).where(eq(repo.id, apiRepo));
		for (const hook of t.deps.repos.headChanged) hook({ id: wsId, orgId, runnerId }, apiRow!, "2222222");
		for (let i = 0; i < 100 && (await flowOf(ids.draft)).changedCount === 0; i++) await Bun.sleep(10);
		const after = await flowOf(ids.draft);
		expect(after.changedCount).toBe(1);
		expect(after.sources.find((s) => s.path === "src/checkout.ts")).toMatchObject({ changed: true, gone: false, linkedBlob: "a1", currentBlob: "a2", commit: { sha: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", author: "Hannah Lee", url: expect.stringContaining("/northport/api/commit/9f8e7d6c") } });
		expect(after.sources.find((s) => s.path === "src/api.ts")).toMatchObject({ changed: false, commit: null });
		const row = await rowOf(ids.draft);
		expect({ active: row.active, nextRunAt: row.nextRunAt, alertState: row.alertState, liveAt: row.liveAt }).toEqual({ active: before.active, nextRunAt: before.nextRunAt, alertState: before.alertState, liveAt: before.liveAt });
		expect(after.health).toBe(healthBefore);
		expect((await t.deps.db.select().from(monitorAlert)).length).toBe(alertsBefore);
		// "Ask the agent to check": the chat's context names the file, the commit and its author, and never a secret's value.
		const context = await describeMonitors(t.deps, wsId, [{ type: "flow", id: ids.draft, title: "Checkout" }, { type: "environment", id: ids.env, title: "staging" }]);
		expect(context[0]!.text).toContain("repos/api/src/checkout.ts: changed since, last in commit 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432 by Hannah Lee");
		expect(context[1]!.text).toContain("TOKEN (secret, set)");
		expect(JSON.stringify(context)).not.toContain(SECRET);
		// The cron monitor written from the same file says so too; the list carries the count for a row or a block.
		expect((await json<CronMonitor>(await alex.get(`/v1/monitors/cron/${ids.cron}`))).changedCount).toBe(1);
		expect((await json<{ flows: FlowListItem[] }>(await alex.get(`/v1/workspaces/${wsId}/monitors/flows`))).flows.find((f) => f.id === ids.draft)!.changedCount).toBe(1);
	});

	test("a message that names the flow as context gives the agent its steps and the changed files with commit and author; the chat shows a chip, and the Draft monitors message is one sentence", async () => {
		// Turns start on a stand-in runner that keeps the prompt it was sent.
		const prompts: string[] = [];
		const ends: ((info: { code?: number }) => void)[] = [];
		const { links, agents, rooms } = t.deps;
		const before = { resolve: agents.resolve, beginTurn: agents.beginTurn, openStream: links.openStream, read: rooms.read };
		agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
		agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
		rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docs.get(docId) ?? new Y.Doc())) as never;
		links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
			prompts.push(params.prompt);
			return { sid: "s1", runnerId, write() {}, close() {}, onData() {}, onEnd: (listener: (info: { code?: number }) => void) => void ends.push(listener) };
		}) as never;
		const turn = async (body: Record<string, unknown>) => {
			const n = prompts.length;
			expect((await alex.post(`/v1/chats/${chatId}/messages`, body)).status).toBe(200);
			for (let i = 0; i < 300 && (prompts.length === n || ends.length < prompts.length); i++) await Bun.sleep(10);
			expect(prompts.length).toBe(n + 1);
			const prompt = prompts.at(-1)!;
			// The turn ends, so the next message starts one.
			ends.at(-1)!({ code: 0 });
			for (let i = 0; i < 300 && (await json<{ status: string }>(await alex.get(`/v1/chats/${chatId}`))).status === "running"; i++) await Bun.sleep(10);
			return prompt;
		};
		const { id: chatId } = await json<{ id: string }>(await alex.get(`/v1/workspaces/${wsId}/chat?canvas=${sheetId}`));
		try {
			// A monitor of another workspace, or none at all, is refused.
			expect((await alex.post(`/v1/chats/${chatId}/messages`, { text: "check it", monitorIds: ["flw_someoneelses"] })).status).toBe(404);

			const prompt = await turn({ text: "Does this flow still hold?", monitorIds: [ids.draft] });
			const path = `.yard/run/context/monitor/${ids.draft}.md`;
			expect(prompt).toContain(`- MONITOR “Checkout” — ${path}; yard flow show ${ids.draft}`);
			// The flow is a file of its own: its steps, and the changed files with commit and author.
			const file = written.get(path)!;
			expect(file).toContain("Steps:\n1. GET ");
			expect(file).toContain("repos/api/src/checkout.ts: changed since, last in commit 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432 by Hannah Lee");
			expect(file).toContain(`yard flow update ${ids.draft} <file.json>`);
			expect(file).not.toContain(SECRET);
			expect(prompt).not.toContain(SECRET);
			const asked = (await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId))).find((m) => m.text === "Does this flow still hold?")!;
			expect(asked.meta.context?.filter((c: { type: string }) => c.type !== "canvas")).toEqual([{ id: ids.draft, type: "flow", title: "Checkout" }]);
			expect(asked.meta.monitorIds).toEqual([ids.draft]);

			// Draft monitors: the message is one sentence with the person's line; the instructions are in the prompt.
			const drafting = await turn({ text: "Draft monitors", sheetId, draftMonitors: { repos: ["api", "web"], kinds: ["flow", "cron"], note: "skip the admin routes" } });
			const shown = (await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId))).find((m) => m.text.startsWith("Draft monitors for"))!;
			expect(shown.text).toBe("Draft monitors for api and web: flows and cron monitors, in the canvas Monitoring.\n\nskip the admin routes");
			expect(shown.meta.draftMonitors).toEqual({ repos: ["api", "web"], kinds: ["flow", "cron"], note: "skip the admin routes" });
			expect(drafting).toContain("# Draft monitors\n");
			expect(drafting).toContain(`\`yard flow create <file.json> --draft --sheet ${sheetId} --source <repo>:<path>\``);
			// It is told what the workspace already has, with the files each was written from, and never a secret's value.
			expect(drafting).toContain("2. The workspace already has these monitors");
			expect(drafting).toMatch(new RegExp(`- Flow “Checkout” \\(${ids.draft}\\), (draft|running): GET `));
			expect(drafting).toContain("written from repos/api/src/checkout.ts");
			expect(drafting).toContain(`- Environment “staging” (${ids.env}), `);
			expect(drafting).toContain("Then say what you left out because a monitor already covers it");
			expect(drafting).not.toContain(SECRET);
			expect(drafting).toEndWith(`<message>\n${shown.text}\n</message>`);
		} finally {
			Object.assign(agents, { resolve: before.resolve, beginTurn: before.beginTurn });
			links.openStream = before.openStream;
			rooms.read = before.read;
		}
	});

	test("Still correct removes the notice until the file changes again; a deleted file says it is gone", async () => {
		const confirmed = await json<MonitorSourceList>(await alex.post(`/v1/monitors/flows/${ids.draft}/sources/confirm`));
		expect(confirmed.changedCount).toBe(0);
		expect(confirmed.sources.find((s) => s.path === "src/checkout.ts")).toMatchObject({ linkedBlob: "a2", changed: false, commit: null });
		files.set("api:src/checkout.ts", { blob: null, commit: { sha: "1234567890abcdef1234567890abcdef12345678", author: "Vic", at: "2026-03-10T10:00:00Z" } });
		await t.deps.monitors.sources.check(wsId, { id: apiRepo, slug: "api" });
		const gone = (await flowOf(ids.draft)).sources.find((s) => s.path === "src/checkout.ts");
		expect(gone).toMatchObject({ changed: true, gone: true, currentBlob: null, commit: { author: "Vic" } });
	});

	test("an agent's new steps confirm the linked files, and can link more", async () => {
		const updated = data<{ flow: Flow }>(await box(null, { op: "monitors.flows.update", id: ids.draft, patch: { steps: [step("{{env.HOST}}/v2/checkout")] }, sources: [{ repo: "api", path: "openapi.yaml" }] }));
		expect(updated.flow.changedCount).toBe(0);
		expect(updated.flow.sources.map((s) => s.path)).toEqual(["openapi.yaml", "src/checkout.ts", "src/api.ts"]);
	});

	test("a runner older than 0.23.0 links the file and says it cannot check it", async () => {
		t.deps.links.version = () => "0.22.0";
		try {
			const added = await json<MonitorSourceList>(await alex.post(`/v1/monitors/cron/${ids.handCron}/sources`, { repoId: apiRepo, path: "src/menu.ts" }));
			expect(added.note).toContain("0.23.0");
			expect(added.sources).toHaveLength(1);
			expect(added.sources[0]).toMatchObject({ linkedBlob: null, checkedAt: null, changed: false });
		} finally {
			t.deps.links.version = () => "0.23.0";
		}
	});

	test("deleting a monitor removes its linked files", async () => {
		expect((await alex.delete(`/v1/monitors/cron/${ids.handCron}`)).status).toBe(200);
		expect(await t.deps.db.select().from(monitorSource).where(eq(monitorSource.monitorId, ids.handCron))).toHaveLength(0);
	});
});

describe("in a project", () => {
	const made = { flow: "", cron: "", env: "" };

	test("what a project's agent makes is always a draft of the project, with its block on the project's document", async () => {
		// No --draft, and `active`: it is a draft all the same.
		const f = data<{ flow: Flow; draft: boolean; where: string }>(await box("menu", { op: "monitors.flows.create", flow: { name: "Menu API", steps: [step("https://shop.example/menu")], schedule: "5m", active: true }, sources: [{ repo: "api", path: "src/menu.ts" }] }));
		made.flow = f.flow.id;
		expect(f.draft).toBe(true);
		expect(f.where).toContain("project");
		expect(f.flow).toMatchObject({ liveAt: null, active: false, nextRunAt: null, webhookToken: null, containerId: projectId, ready: true });
		made.cron = data<{ monitor: CronMonitor }>(await box("menu", { op: "monitors.cron.create", monitor: { name: "Menu import", schedule: "0 4 * * *" } })).monitor.id;
		made.env = data<{ id: string }>(await box("menu", { op: "monitors.env.set", environment: "menu", name: "KEY", secret: true, create: true })).id;
		const projectDoc = docIds.container(wsId, "menu");
		expect(blocksOf(projectDoc).filter(isMonitorBlock).map((b) => monitorIdOf(b)).sort()).toEqual([made.cron, made.env, made.flow].sort());
		// A project's document has no repository blocks.
		expect(blocksOf(projectDoc).some((b) => b.type === "repo")).toBe(false);
		// Nothing of it is in the workspace's document, and none of it runs.
		expect(blocksOf(docIds.workspace(wsId)).some((b) => isMonitorBlock(b) && Object.values(made).includes(monitorIdOf(b)))).toBe(false);
		// `yard insight` is not offered in a project.
		expect(await box("menu", { op: "insights.list" })).toMatchObject({ ok: false });
	});

	test("Made by this project lists them with their files and what each needs; the Monitors page counts them", async () => {
		const out = await json<ContainerOutputs>(await alex.get(`/v1/containers/${projectId}/outputs`));
		expect(out.outputs.map((o) => [o.kind, o.name, o.ready, o.missing])).toEqual([["environment", "menu", false, ["KEY"]], ["flow", "Menu API", true, []], ["cron", "Menu import", true, []]]);
		expect(out.outputs[1]!.sources.map((s) => `${s.repo}:${s.path}`)).toEqual(["api:src/menu.ts"]);
		// The project was made from the workspace's own document: that is where a merge puts them unless another is picked.
		expect(out.target).toEqual({ sheetId: null, docId: docIds.workspace(wsId), name: "Docs" });
		const waiting = await json<MonitorsWaiting>(await alex.get(`/v1/workspaces/${wsId}/monitors/waiting`));
		expect(waiting).toMatchObject({ sheets: [], projects: [{ id: projectId, slug: "menu", title: "Menu", count: 3, ready: 2 }], count: 3 });
		// A tab's "Turn on" does not reach into a project.
		expect((await json<{ turnedOn: unknown[] }>(await alex.post(`/v1/workspaces/${wsId}/monitors/turn-on`, { ids: [made.flow] }))).turnedOn).toEqual([]);
	});

	test("closing or deleting the project with unmerged monitors is refused until the person chooses", async () => {
		for (const res of [await alex.post(`/v1/containers/${projectId}/close?force=true`), await alex.delete(`/v1/containers/${projectId}?force=true`)]) {
			expect(res.status).toBe(409);
			const body = await json<{ code: string; error: string }>(res);
			expect(body.code).toBe("unmerged_outputs");
			expect(body.error).toContain("3 monitors");
		}
		const [row] = await t.deps.db.select().from(container).where(eq(container.id, projectId));
		expect(row).toMatchObject({ closedAt: null, deletedAt: null });
	});

	test("Merge into the workspace turns the ready ones on and puts their blocks on the canvas named; the others stay", async () => {
		const merged = await json<MergeOutputsResult>(await alex.post(`/v1/containers/${projectId}/merge-outputs`, { sheetId }));
		expect(merged.merged.map((o) => [o.kind, o.id])).toEqual([["flow", made.flow], ["cron", made.cron]]);
		expect(merged.stayed.map((o) => [o.kind, o.id, o.missing])).toEqual([["environment", made.env, ["KEY"]]]);
		expect(merged.target).toEqual({ sheetId, docId: docIds.sheet(wsId, sheetId), name: "Monitoring" });
		const live = await flowOf(made.flow);
		expect(live.liveAt).not.toBeNull();
		expect(live).toMatchObject({ containerId: null, active: true, docId: docIds.sheet(wsId, sheetId) });
		expect(live.nextRunAt).not.toBeNull();
		expect((await json<CronMonitor>(await alex.get(`/v1/monitors/cron/${made.cron}`))).pingUrl).toContain("/v1/ping/");
		// On the tab: both blocks, the repository's block (the tab had none), and the flow connected to it.
		const doc = docs.get(docIds.sheet(wsId, sheetId))!;
		const blocks = readBlocks(doc);
		const flowBlock = blocks.find((b) => isMonitorBlock(b) && monitorIdOf(b) === made.flow)!;
		const repoBlock = blocks.find((b) => b.type === "repo")!;
		expect(blocks.filter(isMonitorBlock).map((b) => monitorIdOf(b)).sort()).toEqual([made.cron, made.flow].sort());
		expect(readEdges(doc).map((e) => [e.from, e.to])).toEqual([[flowBlock.id, repoBlock.id]]);
		// The environment still waits in the project.
		expect((await json<ContainerOutputs>(await alex.get(`/v1/containers/${projectId}/outputs`))).outputs.map((o) => o.id)).toEqual([made.env]);
	});

	test("closing with the choice to delete removes what was never merged, and keeps what was", async () => {
		const res = await alex.post(`/v1/containers/${projectId}/close?force=true&outputs=delete`);
		expect(res.status).toBe(200);
		expect(await t.deps.db.select().from(monitorEnvironment).where(eq(monitorEnvironment.id, made.env))).toHaveLength(0);
		expect((await flowOf(made.flow)).liveAt).not.toBeNull();
		expect((await json<MonitorsWaiting>(await alex.get(`/v1/workspaces/${wsId}/monitors/waiting`))).count).toBe(0);
	});
});
