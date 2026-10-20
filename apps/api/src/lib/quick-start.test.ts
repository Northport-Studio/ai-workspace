import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds } from "@yard/shared/canvas";
import { DEFAULT_ALERT_SETTINGS, type QuickStart, type Workspace } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { appConfig, canvasSheet, container, cronMonitor, flow, insightBoard, insightCard, insightSource, orgInvite, orgMember, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { documentFactsOf, quickStartOf, readQuickStart } from "./quick-start.ts";

const NONE = { documents: null, repoConnected: false, invited: false, directProject: false, specProject: false, investigation: false, liveMonitor: false, approvedStat: false, app: false };
const OPEN = { repo: false, context: false, invite: false, work: false, spec: false, prototype: false, investigate: false, monitor: false, numbers: false, app: false };

describe("quick start, from facts", () => {
	test("a step is done from what the workspace holds", () => {
		expect(quickStartOf(NONE, null)).toEqual({ steps: OPEN, done: 0, total: 10, hiddenAt: null });
		const all = quickStartOf({ documents: { context: true, prototype: true }, repoConnected: true, invited: true, directProject: true, specProject: true, investigation: true, liveMonitor: true, approvedStat: true, app: true }, new Date("2026-10-10T08:00:00Z"));
		expect(all).toMatchObject({ done: 10, total: 10, hiddenAt: "2026-10-10T08:00:00.000Z" });
		expect(Object.keys(all.steps)).toEqual(["repo", "context", "invite", "work", "spec", "prototype", "investigate", "monitor", "numbers", "app"]);
	});

	test("the documents decide context and the prototype when they can be read; what was last seen stands in when they cannot", () => {
		expect(quickStartOf({ ...NONE, documents: { context: true, prototype: false } }, null).steps).toMatchObject({ context: true, prototype: false });
		expect(quickStartOf({ ...NONE, documents: null }, null).steps).toMatchObject({ context: false, prototype: false });
		expect(quickStartOf({ ...NONE, documents: null, lastDocuments: { context: false, prototype: true } }, null).steps).toMatchObject({ context: false, prototype: true });
		// The documents read now win over what was seen before.
		expect(quickStartOf({ ...NONE, documents: { context: false, prototype: false }, lastDocuments: { context: true, prototype: true } }, null).steps).toMatchObject({ context: false, prototype: false });
	});

	test("context is a note, a picture, a file or a link; an archived block is nothing", () => {
		expect(documentFactsOf([{ type: "note", archived: { at: "x" } }, { type: "prototype", archived: { at: "x" } }])).toEqual({ context: false, prototype: false });
		for (const type of ["note", "image", "file", "link"]) expect({ type, ...documentFactsOf([{ type }]) }).toEqual({ type, context: true, prototype: false });
		// What the product puts on a board (a repository, a spec, a monitor) is not context someone brought in.
		expect(documentFactsOf([{ type: "repo" }, { type: "spec" }, { type: "flow" }, { type: "setup" }])).toEqual({ context: false, prototype: false });
		expect(documentFactsOf([{ type: "repo" }, { type: "prototype" }])).toEqual({ context: false, prototype: true });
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
		expect(await read()).toEqual({ steps: OPEN, done: 0, total: 10, hiddenAt: null });
	});

	test("each step follows what the workspace holds, however it came about", async () => {
		const d = t.deps.db;
		// Bring things in. A connected repository counts with or without a block on a board.
		const [rp] = await d.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
		await d.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready" });
		expect((await read()).steps).toMatchObject({ repo: true, context: false });

		// With the runner there the tabs are read: a repository block alone is not context, a note on the second tab is.
		online = true;
		const [tab] = await d.insert(canvasSheet).values({ workspaceId: wsId, name: "Research", createdBy: alex.id }).returning();
		addBlock(docOf(docIds.workspace(wsId)), { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: rp!.id, slug: "atlas" });
		expect((await readQuickStart(t.deps, await row())).steps).toMatchObject({ repo: true, context: false, prototype: false });
		addBlock(docOf(docIds.sheet(wsId, tab!.id)), { type: "note", x: 0, y: 0, title: "House rules" });
		// What was read a moment ago is kept for a few seconds unless a tab changes: the change is told.
		for (const told of t.deps.rooms.changed) told(docIds.workspace(wsId), "run_x");
		expect((await read()).steps).toMatchObject({ repo: true, context: true, prototype: false });

		// Alone in the organization: nobody is invited. An invitation that was revoked or has run out is not one; an open one is.
		expect((await read()).steps.invite).toBe(false);
		const soon = new Date(Date.now() + 86_400_000);
		const [inv] = await d.insert(orgInvite).values({ orgId, email: "sam@northport.dev", tokenHash: "hash-of-invite-1", expiresAt: soon, createdBy: alex.id, revokedAt: new Date() }).returning();
		await d.insert(orgInvite).values({ orgId, email: "kim@northport.dev", tokenHash: "hash-of-invite-2", expiresAt: new Date(Date.now() - 1000), createdBy: alex.id });
		await d.insert(orgInvite).values({ orgId, tokenHash: "hash-of-invite-3", expiresAt: soon, createdBy: alex.id, maxUses: 1, uses: 1 });
		// An invitation to another workspace of the organization is not one to this workspace.
		await d.insert(orgInvite).values({ orgId, email: "ola@northport.dev", tokenHash: "hash-of-invite-4", expiresAt: soon, createdBy: alex.id, workspaceId: "ws_another", workspaceRole: "editor" });
		expect((await read()).steps.invite).toBe(false);
		await d.update(orgInvite).set({ revokedAt: null }).where(eq(orgInvite.id, inv!.id));
		expect((await read()).steps.invite).toBe(true);
		// With the invitation gone, a second member of the organization is the same step.
		await d.update(orgInvite).set({ revokedAt: new Date() }).where(eq(orgInvite.id, inv!.id));
		expect((await read()).steps.invite).toBe(false);
		const sam = await t.signUp("sam@northport.dev", "Sam");
		await d.insert(orgMember).values({ orgId, userId: sam.id, role: "member" });
		expect((await read()).steps.invite).toBe(true);

		// Ask for something. A project that starts with a spec is `spec`, one that works at once is `work`; a deleted one is neither.
		const [planned] = await d.insert(container).values({ workspaceId: wsId, slug: "planned", title: "Planned", instructions: "x", status: "draft", flow: "spec", deletedAt: new Date() }).returning();
		expect((await read()).steps).toMatchObject({ work: false, spec: false });
		await d.update(container).set({ deletedAt: null }).where(eq(container.id, planned!.id));
		expect((await read()).steps).toMatchObject({ work: false, spec: true });
		await d.insert(container).values({ workspaceId: wsId, slug: "quick", title: "Quick", instructions: "x", status: "ready", flow: "direct" });
		expect((await read()).steps).toMatchObject({ work: true, spec: true });

		// A prototype block on a board.
		addBlock(docOf(docIds.workspace(wsId)), { type: "prototype", x: 0, y: 0, title: "Checkout" } as never);
		for (const told of t.deps.rooms.changed) told(docIds.workspace(wsId), "run_x");
		expect((await read()).steps.prototype).toBe(true);

		// An ordinary tab is no investigation; a tab of that kind is.
		expect((await read()).steps.investigate).toBe(false);
		await d.insert(canvasSheet).values({ workspaceId: wsId, name: "Why is checkout slow?", kind: "investigation", createdBy: alex.id });
		expect((await read()).steps.investigate).toBe(true);

		// Keep it running. A draft monitor is not live; turning it on is.
		const [draft] = await d.insert(cronMonitor).values({ orgId, workspaceId: wsId, name: "Nightly backup", pingToken: "ping-token-000000000000000", schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, liveAt: null }).returning();
		expect((await read()).steps.monitor).toBe(false);
		// A project's own monitor, not merged into the workspace, is not the workspace's.
		await d.insert(flow).values({ orgId, workspaceId: wsId, containerId: planned!.id, name: "API health", steps: [], webhookToken: "hook-token-0000000000000000", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE });
		expect((await read()).steps.monitor).toBe(false);
		await d.update(cronMonitor).set({ liveAt: new Date() }).where(eq(cronMonitor.id, draft!.id));
		expect((await read()).steps.monitor).toBe(true);

		// A stat whose query waits for approval is not one; approved, it is.
		const [src] = await d.insert(insightSource).values({ orgId, workspaceId: wsId, name: "Shop", display: "db:5432/shop", sslMode: "require" }).returning();
		const [holder] = await d.insert(insightBoard).values({ orgId, workspaceId: wsId, sourceId: src!.id, name: "Shop", holder: true }).returning();
		const [stat] = await d.insert(insightCard).values({ boardId: holder!.id, question: "Orders?", title: "Orders", sql: "", viz: "stat", status: "proposed" }).returning();
		expect((await read()).steps.numbers).toBe(false);
		await d.update(insightCard).set({ status: "approved", sql: "select count(*) as value from orders" }).where(eq(insightCard.id, stat!.id));
		expect((await read()).steps.numbers).toBe(true);

		// An app of the organization's defaults or of one project is not the workspace's; a disabled one neither.
		const spec = { name: "web", dir: ".", run: "bun run start", port: 3000 } as never;
		await d.insert(appConfig).values({ scope: "org", orgId, repoId: rp!.id, name: "web", spec });
		await d.insert(appConfig).values({ scope: "container", orgId, workspaceId: wsId, containerId: planned!.id, repoId: rp!.id, name: "web", spec });
		const [app] = await d.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: wsId, repoId: rp!.id, name: "web", spec, disabled: true }).returning();
		expect((await read()).steps.app).toBe(false);
		await d.update(appConfig).set({ disabled: false }).where(eq(appConfig.id, app!.id));
		const done = await read();
		expect(done).toMatchObject({ done: 10, total: 10 });
		expect(Object.values(done.steps).every(Boolean)).toBe(true);

		// The note is taken off again: the step is open again.
		docs.set(docIds.sheet(wsId, tab!.id), new Y.Doc());
		for (const told of t.deps.rooms.changed) told(docIds.sheet(wsId, tab!.id), "run_x");
		expect((await read()).steps.context).toBe(false);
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
