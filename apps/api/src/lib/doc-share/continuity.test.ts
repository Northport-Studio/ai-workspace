/**
 * DM26: a share link made before the move opens the same doc after it; doc ids held by monitors that named a canvas by
 * an old address are re-pointed (the old value kept as a mark); a queued message's gone sheet is cleared; ids that are
 * current are left alone, and a second run changes nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds, pageFragment } from "@yard/shared/canvas";
import { DEFAULT_ALERT_SETTINGS, type DocShareState } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasSheet, chat, chatQueue, container, cronMonitor, dataMigration, legacyArchive, monitorEnvironment, workspace } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../../testing/harness.ts";
import { addAliases } from "../aliases.ts";
import { docContinuityJob } from "../migrate/jobs/doc-continuity.ts";
import { runJob } from "../migrate/run.ts";
import { repairDocIds } from "./continuity.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;
let ws: string;
let shareUrl: string;
let renamed: string;
let tab: string;
let dead: string;
let queued: string;
const docs = new Map<string, Y.Doc>();
const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
const GONE_SHEET = "sht_0000000000000000000000gone";
const ping = (n: number) => `png_continuity_token_${n}`;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	ws = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId) });
	links.isOnline = () => true;
	links.call = (async () => ({ ok: true })) as never;
	rooms.read = (async (id: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(id))) as never;
	const meta = addDoc(docOf(docIds.workspace(ws)), { title: "Spring launch", by: "Alex Kim", byId: alex.id });
	applyMarkdownToFragment(pageFragment(docOf(docIds.workspace(ws)), meta.id), "The plan.");
	shareUrl = (await json<DocShareState>(await alex.put(`/v1/workspaces/${ws}/docs/${meta.id}/share`))).share!.url!;

	// A project canvas renamed since a monitor was placed on it, a live tab, a dead extra canvas and a gone sheet.
	const [c] = await db.insert(container).values({ workspaceId: ws, slug: "checkout-v2", title: "Checkout", instructions: "x", status: "ready", createdBy: alex.id }).returning();
	await addAliases(db, [{ orgId, kind: "container_slug", scopeId: ws, oldValue: "checkout", targetKind: "container", targetId: c!.id }]);
	tab = (await db.insert(canvasSheet).values({ workspaceId: ws, name: "Tab", kind: "tab" }).returning())[0]!.id;
	dead = (await db.insert(canvasSheet).values({ workspaceId: ws, name: "Old", kind: "canvas" }).returning())[0]!.id;
	const monitor = (n: number, docId: string) => db.insert(cronMonitor).values({ orgId, workspaceId: ws, name: `M${n}`, pingToken: ping(n), schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, docId }).returning();
	renamed = (await monitor(1, docIds.container(ws, "checkout")))[0]!.id;
	await monitor(2, docIds.sheet(ws, tab));
	await monitor(3, docIds.container(ws, "never-was"));
	await db.insert(monitorEnvironment).values({ orgId, workspaceId: ws, name: "production", isDefault: true, docId: docIds.sheet(ws, dead) });
	const [ch] = await db.insert(chat).values({ workspaceId: ws, containerId: null, userId: alex.id }).returning();
	queued = (await db.insert(chatQueue).values({ chatId: ch!.id, userId: alex.id, text: "next", sheetId: GONE_SHEET }).returning())[0]!.id;
	await db.insert(chatQueue).values({ chatId: ch!.id, userId: alex.id, text: "from the tab", sheetId: tab });
});
afterAll(() => t.close());

const open = () => t.request(new URL(shareUrl).pathname, { origin: null });

describe("doc continuity", () => {
	test("re-points stale doc ids, keeps their old values, and leaves current ones", async () => {
		expect((await open()).status).toBe(200);
		const { db } = t.deps;
		const report = await repairDocIds(db, ws);
		expect(report.repointed).toEqual({ "cron_monitor.doc_id": 1, "monitor_environment.doc_id": 1 });
		expect(report.queueCleared).toBe(1);
		expect(report.unresolved).toEqual([docIds.container(ws, "never-was")]);

		const monitors = new Map((await db.select().from(cronMonitor).where(eq(cronMonitor.workspaceId, ws))).map((m) => [m.name, m.docId]));
		expect(monitors.get("M1")).toBe(docIds.container(ws, "checkout-v2"));
		expect(monitors.get("M2")).toBe(docIds.sheet(ws, tab));
		expect(monitors.get("M3")).toBe(docIds.container(ws, "never-was"));
		const [env] = await db.select().from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, ws));
		expect(env!.docId).toBe(docIds.workspace(ws));
		const sheets = new Map((await db.select().from(chatQueue)).map((q) => [q.text, q.sheetId]));
		expect(sheets.get("next")).toBeNull();
		expect(sheets.get("from the tab")).toBe(tab);

		const [kept] = await db.select().from(legacyArchive).where(and(eq(legacyArchive.tableName, "cron_monitor.doc_id"), eq(legacyArchive.rowId, renamed)));
		expect(kept!.data).toEqual({ value: docIds.container(ws, "checkout") });
		const [keptQueue] = await db.select().from(legacyArchive).where(eq(legacyArchive.rowId, queued));
		expect(keptQueue!.data).toEqual({ value: GONE_SHEET });
	});

	test("the job runs on layout v2 projects, changes nothing the second time, and the share link still opens", async () => {
		const { db } = t.deps;
		expect(await docContinuityJob.scopes(t.deps)).not.toContain(ws);
		await db.update(workspace).set({ layoutVersion: 2 }).where(eq(workspace.id, ws));
		expect(await docContinuityJob.scopes(t.deps)).toContain(ws);
		const marks = (await db.select().from(legacyArchive)).length;
		expect(await runJob(t.deps, docContinuityJob, ws, "test")).toBe("done");
		expect((await db.select().from(legacyArchive)).length).toBe(marks);
		expect(await db.select().from(dataMigration).where(eq(dataMigration.name, "doc-continuity"))).toHaveLength(1);
		const res = await open();
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("Spring launch");
	});
});
