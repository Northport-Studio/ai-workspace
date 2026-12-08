/**
 * The Jira mod (`mods/jira`, plan 04): set up with each person's API token, Jira's signed webhook keeps one
 * `jira.issue` per issue (a second call sets it, never a second), a project started from an issue links to it, and
 * when the project is ready the issue moves on with the starter's key. The workspace's computer is faked.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModRunResult, ModSetupDto, ModWebhookCreated, StoredEntityList } from "@yard/shared/contract";
import { container, runner, workspace } from "../db/schema/index.ts";
import { syncLinks } from "../lib/links.ts";
import { runProjectEvent } from "../lib/mods/project-events.ts";
import { processPendingWebhooks } from "../lib/mods/webhooks.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("the Jira mod", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	let wsId: string;
	let orgId: string;
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	const json = async <T>(res: Response | Promise<Response>) => {
		const r = await res;
		if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
		return (await r.json()) as T;
	};
	type Issue = StoredEntityList["entities"][number];
	const issues = async () => (await json<StoredEntityList>(mia.get(`${base}/entities?kind=jira.issue`))).entities;
	const data = <T>(e: Issue, type: string) => e.components[type]?.data as T;
	const event = (key: string, summary: string, status: string, category: string) =>
		JSON.stringify({ webhookEvent: "jira:issue_updated", issue: { key, self: `https://northport.atlassian.net/rest/api/3/issue/1${key.slice(4)}`, fields: { summary, status: { name: status, statusCategory: { key: category } } } } });
	const hook = (id: string, body: string, secret: string) =>
		t.request(`/v1/hooks/${id}`, { method: "POST", body, headers: { "content-type": "application/json", "x-hub-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } });

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "mia@northport.dev", role: "member" })).json()) as { url: string };
		mia = await t.signUp("mia@northport.dev", "Mia Chen");
		await mia.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.66.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		base = `/v1/workspaces/${wsId}`;
		await json(alex.put(`${base}/mods/jira/enabled`, { scope: "workspace", enabled: true }));
		t.deps.links.isOnline = () => true;
		t.deps.links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
			calls.push({ method, params });
			return { status: (params.request as { method: string }).method === "POST" ? 204 : 200, headers: { "content-type": "application/json" }, body: `{"emailAddress":"mia@northport.dev"}`, truncated: false, ms: 3 };
		}) as typeof t.deps.links.call;
	});
	afterAll(() => t.close());

	test("set up: each person's key, the site, and the key tested", async () => {
		const setup = await json<ModSetupDto>(mia.get(`${base}/mods/jira/setup`));
		expect(setup.secrets.map((s) => [s.name, s.scope, s.setupStep])).toEqual([
			["JIRA_EMAIL", "person", 3],
			["JIRA_TOKEN", "person", 4],
		]);
		await json(mia.put(`${base}/mods/jira/secrets/JIRA_EMAIL`, { scope: "person", value: "mia@northport.dev" }));
		const after = await json<ModSetupDto>(mia.put(`${base}/mods/jira/secrets/JIRA_TOKEN`, { scope: "person", value: "jira-tok-1" }));
		expect(after.secrets.every((s) => s.ready)).toBe(true);

		const siteArgs = { site: "northport.atlassian.net", transition: "31" };
		const siteApproval = await json<{ id: string }>(alex.post(`${base}/mod-actions/jira.site/approvals`, { with: siteArgs }));
		expect((await json<ModRunResult>(alex.post(`${base}/mod-actions/jira.site/run`, { with: siteArgs, approval: siteApproval.id }))).status).toBe("done");
		const me = await json<ModRunResult>(mia.post(`${base}/mod-actions/jira.me/run`, { with: {} }));
		expect(me.status).toBe("done");
		const call = calls.at(-1)!;
		expect(call.params).toMatchObject({ plainSecrets: { JIRA_EMAIL: "mia@northport.dev", JIRA_TOKEN: "jira-tok-1" }, allow: ["*.atlassian.net"] });
		expect((call.params.request as { url: string }).url).toBe("https://northport.atlassian.net/rest/api/3/myself");
	});

	test("set up: the site as a field step and the status mapping, kept in the org's cache where the steps read them", async () => {
		const setup = await json<ModSetupDto>(mia.get(`${base}/mods/jira/setup`));
		expect(setup.steps.map((s) => s.type)).toEqual(["field", "link", "secret", "secret", "test", "text", "webhook", "mapping"]);
		// Only org admins answer; a member is refused.
		expect((await mia.put(`${base}/mods/jira/setup/site`, { value: { host: "x.atlassian.net" } })).status).toBe(403);
		const missing = await alex.put(`${base}/mods/jira/setup/site`, { value: { projects: "SHOP" } });
		expect(missing.status).toBe(400);
		expect(await missing.text()).toContain("Site is needed");
		expect((await alex.put(`${base}/mods/jira/setup/nope`, { value: { a: "b" } })).status).toBe(404);

		const site = await json<ModSetupDto>(alex.put(`${base}/mods/jira/setup/site`, { value: { host: " northport.atlassian.net ", projects: "SHOP", transition: "31" } }));
		expect(site.answers?.site).toEqual({ host: "northport.atlassian.net", projects: "SHOP", transition: "31" });
		// jira.me reads the same `site` the field step kept.
		expect((await json<ModRunResult>(mia.post(`${base}/mod-actions/jira.me/run`, { with: {} }))).status).toBe("done");
		expect((calls.at(-1)!.params.request as { url: string }).url).toBe("https://northport.atlassian.net/rest/api/3/myself");

		expect((await alex.put(`${base}/mods/jira/setup/statuses`, { value: { "To Do": "Shipped" } })).status).toBe(400);
		const mapped = await json<ModSetupDto>(alex.put(`${base}/mods/jira/setup/statuses`, { value: { "To Do": "Ready to start", "In Progress": "Working", "In Review": "Ready to push", Done: "Done" } }));
		expect(mapped.answers?.statuses).toMatchObject({ "In Review": "Ready to push" });
		expect((await json<ModSetupDto>(mia.get(`${base}/mods/jira/setup`))).answers?.statuses?.Done).toBe("Done");
	});

	test("Jira's signed webhook keeps one issue per key; a bad signature is refused", async () => {
		const made = await json<ModWebhookCreated>(alex.post(`${base}/mods/jira/webhooks`, { system: "jira.inbound", scope: "workspace" }));
		const secret = made.secret!;
		// The setup's webhook step waits for a first event: no call yet.
		expect(made.webhook).toMatchObject({ lastAt: null, failCount: 0 });
		const hookNow = async () => (await json<{ webhooks: { id: string; lastAt: string | null; failCount: number }[] }>(alex.get(`${base}/mods/jira/webhooks`))).webhooks.find((h) => h.id === made.webhook.id)!;
		expect((await hook(made.webhook.id, event("SHOP-12", "Checkout breaks on Safari", "To Do", "new"), "wrong")).status).toBe(401);
		expect(await hookNow()).toMatchObject({ failCount: 1 });

		expect((await hook(made.webhook.id, event("SHOP-12", "Checkout breaks on Safari", "To Do", "new"), secret)).status).toBe(200);
		// A good event: when it came, and the refusals cleared.
		const received = await hookNow();
		expect(received.failCount).toBe(0);
		expect(Date.now() - new Date(received.lastAt!).getTime()).toBeLessThan(60_000);
		expect((await hook(made.webhook.id, event("SHOP-12", "Checkout breaks on Safari 17", "In Progress", "indeterminate"), secret)).status).toBe(200);
		// The setup mapping saved above (In Progress → Working) names the status.
		expect(await processPendingWebhooks(t.deps)).toBe(2);
		const [issue, ...more] = await issues();
		expect(more).toHaveLength(0);
		expect(data<{ text: string }>(issue!, "Title").text).toBe("SHOP-12 Checkout breaks on Safari 17");
		expect(data<{ state: string; label: string }>(issue!, "Status")).toMatchObject({ state: "indeterminate", label: "Working" });
		expect(data<{ service: string; externalId: string }>(issue!, "Link")).toMatchObject({ service: "jira", externalId: "SHOP-12" });
	});

	test("a project started from the issue moves it on when the project is ready", async () => {
		const [issue] = await issues();
		const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "safari", title: "Fix Safari checkout", instructions: "x", status: "ready", createdBy: mia.id, startedBy: mia.id }).returning();
		await syncLinks(t.deps.db, { workspaceId: wsId, originKey: `project:${row!.id}#started_from`, fromKey: `project:${row!.id}`, targets: [{ key: `jira.issue:${issue!.id}`, relation: "started_from" }], userId: mia.id });

		calls.length = 0;
		expect(await runProjectEvent(t.deps, row!, orgId)).toEqual(["jira.move"]);
		const call = calls.find((c) => c.method === "mods.http")!;
		expect(call.params.request).toMatchObject({ method: "POST", url: "https://northport.atlassian.net/rest/api/3/issue/SHOP-12/transitions" });
		expect(JSON.parse((call.params.request as { body: string }).body)).toEqual({ transition: { id: "31" } });
		expect(call.params).toMatchObject({ plainSecrets: { JIRA_TOKEN: "jira-tok-1" } });
		const [moved] = await issues();
		expect(data<{ state: string; label: string }>(moved!, "Status")).toMatchObject({ state: "done", label: "Moved on (Fix Safari checkout)" });
	});

	test("a project not started from an issue moves nothing", async () => {
		const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "other", title: "Other", instructions: "x", status: "ready", createdBy: mia.id, startedBy: mia.id }).returning();
		calls.length = 0;
		expect(await runProjectEvent(t.deps, row!, orgId)).toEqual([]);
		expect(calls).toHaveLength(0);
	});
});
