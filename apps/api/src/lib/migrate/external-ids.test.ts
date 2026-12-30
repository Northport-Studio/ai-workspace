/**
 * DM41: identifiers that live outside Yard keep working through the migration. Each fixture is made with the value an
 * outside party holds before the data migrations run (a share link, a webhook address, a ping URL, a public page's
 * slug, a CLI's `workspaceId`, a branch with its open PR); after every job has run, each entry point is hit with that
 * same value and must still find its row.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds, pageFragment } from "@yard/shared/canvas";
import { DEFAULT_ALERT_SETTINGS, type DocShareState, FlowStep } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, containerRepo, cronMonitor, docShare, feedbackForm, flow, modWebhook, publicHost, repo, statusPage } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../../testing/harness.ts";
import { DataMigrations } from "./index.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;
let ws: string;
let shareUrl: string;
let shareHash: string;
let ctrId: string;
const docs = new Map<string, Y.Doc>();
const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;

const PING = "png_external_ids_ping_00001";
const FLOW_HOOK = "hook-token-external-ids-0001";
const MOD_HOOK = "hk_externalids0001";
const STATUS = "northport-status";
const FEEDBACK = "northport-feedback";
const BRANCH = "ctr/checkout";
const LABEL = "web-checkout";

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
	shareHash = (await db.select().from(docShare))[0]!.tokenHash;

	await db.insert(cronMonitor).values({ orgId, workspaceId: ws, name: "Backup", pingToken: PING, schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE });
	await db.insert(flow).values({ orgId, workspaceId: ws, name: "Thumbs", steps: [FlowStep.parse({ id: "s1", name: "Health", method: "GET", url: "https://api.northport.dev/health" })], webhookToken: FLOW_HOOK, alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE });
	await db.insert(modWebhook).values({ id: MOD_HOOK, orgId, modId: "jira", system: "jira", scope: "workspace", workspaceId: ws, verify: "hmac-sha256" });
	await t.deps.secrets.put("instance", MOD_HOOK, `mod-hook:${MOD_HOOK}`, "whsec_fixture");
	await db.insert(statusPage).values({ orgId, workspaceId: ws, slug: STATUS, title: "Northport status", published: true });
	await db.insert(feedbackForm).values({ orgId, workspaceId: ws, slug: FEEDBACK, title: "Feedback", published: true });
	const [c] = await db.insert(container).values({ workspaceId: ws, slug: "checkout", title: "Checkout", instructions: "x", status: "ready", createdBy: alex.id }).returning();
	ctrId = c!.id;
	const [r] = await db.insert(repo).values({ orgId, slug: "web", fullName: "northport/web", cloneUrl: "https://github.com/northport/web.git" }).returning();
	await db.insert(containerRepo).values({ containerId: ctrId, repoId: r!.id, mode: "worktree", branch: BRANCH, base: "origin/main", prNumber: 42, prUrl: "https://github.com/northport/web/pull/42", prState: "open" });
	await db.insert(publicHost).values({ label: LABEL, orgId, containerId: ctrId, repoId: r!.id, appName: "web", port: "http" });

	await new DataMigrations(t.deps).run();
}, 60_000);
afterAll(() => t.close());

describe("external identifiers after the data migrations", () => {
	test("a doc share link opens the same doc; its token hash is unchanged", async () => {
		const res = await t.request(new URL(shareUrl).pathname, { origin: null });
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("Spring launch");
		expect((await t.deps.db.select().from(docShare))[0]!.tokenHash).toBe(shareHash);
	});

	test("a cron monitor's ping URL still finds its monitor", async () => {
		expect((await t.request(`/v1/ping/${PING}`, { origin: null })).status).toBe(200);
		expect((await t.request("/v1/ping/png_never_issued_token_0000", { origin: null })).status).toBe(404);
	});

	test("a flow's webhook address is still its own", async () => {
		const res = await t.request(`/v1/hooks/flows/${FLOW_HOOK}`, { method: "POST", origin: null });
		expect(res.status).not.toBe(404);
		expect((await t.request("/v1/hooks/flows/hook-token-never-issued-0000", { method: "POST", origin: null })).status).toBe(404);
	});

	test("a mod webhook's address is recognised (its signature is what refuses an unsigned call)", async () => {
		const res = await t.request(`/v1/hooks/${MOD_HOOK}`, { method: "POST", origin: null, json: {} });
		expect(res.status).toBe(401);
		expect((await t.request("/v1/hooks/hk_neverissued0000", { method: "POST", origin: null, json: {} })).status).toBe(404);
	});

	test("public status and feedback pages answer at their slugs", async () => {
		expect((await t.request(`/v1/status/${STATUS}`, { origin: null })).status).toBe(200);
		expect((await t.request(`/v1/feedback-forms/${FEEDBACK}`, { origin: null })).status).toBe(200);
	});

	test("a CLI holding the workspace id still reaches it at /v1/workspaces", async () => {
		const res = await alex.get(`/v1/workspaces/${ws}`);
		expect(res.status).toBe(200);
		expect(((await res.json()) as { id: string }).id).toBe(ws);
		expect((await alex.get(`/v1/projects/${ws}`)).status).toBe(200);
	});

	test("the branch, its open PR and the public host label are kept", async () => {
		const { db } = t.deps;
		const [row] = await db.select().from(containerRepo).where(eq(containerRepo.containerId, ctrId));
		expect(row).toMatchObject({ branch: BRANCH, prNumber: 42, prState: "open", prUrl: "https://github.com/northport/web/pull/42" });
		const [host] = await db.select().from(publicHost).where(eq(publicHost.label, LABEL));
		expect(host).toBeTruthy();
	});
});
