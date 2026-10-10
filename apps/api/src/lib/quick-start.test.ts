import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds } from "@yard/shared/canvas";
import { DEFAULT_ALERT_SETTINGS, type QuickStart, type Workspace } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasSheet, container, cronMonitor, flow, insightBoard, insightCard, insightSource, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { boardFactsOf, quickStartOf, readQuickStart } from "./quick-start.ts";

const NONE = { boards: null, repoMounted: false, specProject: false, liveMonitor: false, approvedStat: false };

describe("quick start, from facts", () => {
	test("a step is done from what the workspace holds", () => {
		expect(quickStartOf(NONE, null)).toEqual({ steps: { repo: false, pin: false, spec: false, monitors: false, stats: false }, done: 0, total: 5, hiddenAt: null });
		const all = quickStartOf({ boards: { repoBlock: true, pinned: true }, repoMounted: true, specProject: true, liveMonitor: true, approvedStat: true }, new Date("2026-10-10T08:00:00Z"));
		expect(all).toMatchObject({ done: 5, total: 5, hiddenAt: "2026-10-10T08:00:00.000Z" });
	});

	test("the boards decide the repository and the pin when they can be read; a mounted repository stands in when they cannot", () => {
		// Mounted, but its block was taken off every tab: the boards say so.
		expect(quickStartOf({ ...NONE, boards: { repoBlock: false, pinned: false }, repoMounted: true }, null).steps.repo).toBe(false);
		expect(quickStartOf({ ...NONE, boards: null, repoMounted: true }, null).steps).toMatchObject({ repo: true, pin: false });
		// What was last seen on the boards stays the answer while they cannot be read.
		expect(quickStartOf({ ...NONE, boards: null, lastBoards: { repoBlock: false, pinned: true } }, null).steps).toMatchObject({ repo: false, pin: true });
	});

	test("an archived block is neither a repository on a board nor a pin", () => {
		expect(boardFactsOf([{ type: "repo", archived: { at: "x" } }, { type: "note", pinned: true, archived: { at: "x" } }])).toEqual({ repoBlock: false, pinned: false });
		expect(boardFactsOf([{ type: "note" }, { type: "repo" }, { type: "link", pinned: true }])).toEqual({ repoBlock: true, pinned: true });
	});
});

describe("quick start, from a workspace", () => {
	let t: TestApp;
	let alex: TestUser;
	let vic: TestUser;
	let orgId: string;
	let wsId: string;
	const docs = new Map<string, Y.Doc>();
	const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
	let online = false;
	const read = async () => ((await (await alex.get(`/v1/workspaces/${wsId}`)).json()) as Workspace).quickStart;
	const row = async () => (await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId)))[0]!;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		vic = await t.signUp("vic@elsewhere.dev", "Vic");
		await vic.post("/v1/orgs", { name: "Elsewhere" });
		const d = t.deps.db;
		const [host] = await d.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash-of-a-token", version: "0.23.0" }).returning();
		const [ws] = await d.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		t.deps.links.isOnline = () => online;
		t.deps.rooms.read = (async (docId: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(docOf(docId))) as never;
	});
	afterAll(() => t.close());

	test("a new workspace has nothing done, and the guide is shown", async () => {
		expect(await read()).toEqual({ steps: { repo: false, pin: false, spec: false, monitors: false, stats: false }, done: 0, total: 5, hiddenAt: null });
	});

	test("each step follows what the workspace holds, however it came about", async () => {
		const d = t.deps.db;
		// A mounted repository counts while the boards cannot be read.
		const [rp] = await d.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
		await d.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready" });
		expect((await read()).steps).toMatchObject({ repo: true, pin: false });

		// With the runner there the tabs are read: the repository has no block on any of them yet.
		online = true;
		expect((await readQuickStart(t.deps, await row())).steps).toMatchObject({ repo: false, pin: false });
		// A repository block on the second tab, a pin on the first.
		const [tab] = await d.insert(canvasSheet).values({ workspaceId: wsId, name: "Research", createdBy: alex.id }).returning();
		addBlock(docOf(docIds.sheet(wsId, tab!.id)), { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: rp!.id, slug: "atlas" });
		addBlock(docOf(docIds.workspace(wsId)), { type: "note", x: 0, y: 0, title: "House rules", pinned: true });
		// What was read a moment ago is kept for a few seconds unless a tab changes: the change is told.
		for (const told of t.deps.rooms.changed) told(docIds.workspace(wsId), "run_x");
		expect((await read()).steps).toMatchObject({ repo: true, pin: true, spec: false, monitors: false, stats: false });

		// A project made any other way is not "from a spec"; one with a spec block is. A deleted one is not there.
		const [plain] = await d.insert(container).values({ workspaceId: wsId, slug: "plain", title: "Plain", instructions: "x", status: "draft" }).returning();
		expect((await read()).steps.spec).toBe(false);
		await d.update(container).set({ specBlockId: "blk_spec", deletedAt: new Date() }).where(eq(container.id, plain!.id));
		expect((await read()).steps.spec).toBe(false);
		await d.update(container).set({ deletedAt: null }).where(eq(container.id, plain!.id));
		expect((await read()).steps.spec).toBe(true);

		// A draft monitor is not live; turning it on is.
		const [draft] = await d.insert(cronMonitor).values({ orgId, workspaceId: wsId, name: "Nightly backup", pingToken: "ping-token-000000000000000", schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, liveAt: null }).returning();
		expect((await read()).steps.monitors).toBe(false);
		// A project's own monitor, not merged into the workspace, is not the workspace's.
		await d.insert(flow).values({ orgId, workspaceId: wsId, containerId: plain!.id, name: "API health", steps: [], webhookToken: "hook-token-0000000000000000", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE });
		expect((await read()).steps.monitors).toBe(false);
		await d.update(cronMonitor).set({ liveAt: new Date() }).where(eq(cronMonitor.id, draft!.id));
		expect((await read()).steps.monitors).toBe(true);

		// A stat whose query waits for approval is not one; approved, it is.
		const [src] = await d.insert(insightSource).values({ orgId, workspaceId: wsId, name: "Shop", display: "db:5432/shop", sslMode: "require" }).returning();
		const [holder] = await d.insert(insightBoard).values({ orgId, workspaceId: wsId, sourceId: src!.id, name: "Shop", holder: true }).returning();
		const [stat] = await d.insert(insightCard).values({ boardId: holder!.id, question: "Orders?", title: "Orders", sql: "", viz: "stat", status: "proposed" }).returning();
		expect((await read()).steps.stats).toBe(false);
		await d.update(insightCard).set({ status: "approved", sql: "select count(*) as value from orders" }).where(eq(insightCard.id, stat!.id));
		const done = await read();
		expect(done).toMatchObject({ done: 5, total: 5, steps: { repo: true, pin: true, spec: true, monitors: true, stats: true } });

		// The pin is taken off again: the step is open again.
		docs.set(docIds.workspace(wsId), new Y.Doc());
		for (const told of t.deps.rooms.changed) told(docIds.workspace(wsId), "run_x");
		expect((await read()).steps.pin).toBe(false);
	});

	test("hiding the guide is kept on the workspace and can be undone; another organization cannot", async () => {
		expect((await vic.put(`/v1/workspaces/${wsId}/quick-start`, { hidden: true })).status).toBe(404);
		const hidden = (await (await alex.put(`/v1/workspaces/${wsId}/quick-start`, { hidden: true })).json()) as { quickStart: QuickStart };
		expect(hidden.quickStart.hiddenAt).not.toBeNull();
		expect((await read()).hiddenAt).toBe(hidden.quickStart.hiddenAt);
		// The list of workspaces carries it too.
		const list = (await (await alex.get(`/v1/orgs/${orgId}/workspaces`)).json()) as { workspaces: Workspace[] };
		expect(list.workspaces.find((w) => w.id === wsId)!.quickStart.hiddenAt).toBe(hidden.quickStart.hiddenAt);
		const shown = (await (await alex.put(`/v1/workspaces/${wsId}/quick-start`, { hidden: false })).json()) as { quickStart: QuickStart };
		expect(shown.quickStart.hiddenAt).toBeNull();
	});
});
