/**
 * Status pages end to end on the API: tenant isolation, what the public answers (JSON, HTML, summary, feed, badge)
 * show and never show, double opt-in subscriptions and their emails, maintenance, auto-incidents and the AI draft's
 * refusal and apply paths. No runner: drafts are refused while it is offline, and a ready draft is planted to test
 * applying it.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { redactStepResult } from "@yard/monitors";
import { DEFAULT_ALERT_SETTINGS, FlowStep, type StepResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { cronMonitor, flow, flowRun, flowStepResult, incidentDraft, incidentEvidence, incidentPostmortem, maintenanceWindow, monitorEnvironment, monitorEnvVar, workspace, workspaceMember } from "../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
import { envSecretName } from "../lib/monitors/environments.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;
let otherWsFlow: string;
let flowId: string;
let flow2Id: string;
let cronId: string;
let pageId: string;
let componentId: string;

const PRIVATE_URL = "https://internal-billing.northport.dev/v2/health";
const STEP_NAME = "Check private billing endpoint";
const ENV_VALUE = "env-value-host-9f3a";
const SECRET_VALUE = "s3cret-token-77c1";
const FLOW_NAME = "Billing API probe (internal)";

const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

function stepResult(status: StepResult["status"]): StepResult {
	// As a runner records it: the workspace's secret values masked in the engine (`secretNames`), before the API sees it.
	return redactStepResult({ index: 0, stepId: "s1", name: STEP_NAME, method: "GET", url: PRIVATE_URL, status, statusCode: status === "passed" ? 200 : 503, responseTimeMs: 120, responseBody: `{"key":"${SECRET_VALUE}"}`, responseHeaders: { server: "billing" }, responseContentType: "application/json", assertionResults: [{ type: "status_code", expected: 200, actual: 503, passed: status === "passed" }], logOutput: [`using ${ENV_VALUE}`], error: status === "passed" ? null : `upstream said ${SECRET_VALUE}` }, [SECRET_VALUE]);
}

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "ops", name: "Ops", status: "ready", createdBy: alex.id }).returning();
	const [other] = await db.insert(workspace).values({ orgId, slug: "other", name: "Other", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vic@northport.dev", role: "member" }));
	viewer = await t.signUp("vic@northport.dev");
	await viewer.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: viewer.id, role: "viewer" });
	outsider = await t.signUp("eve@elsewhere.dev");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });

	const [env] = await db.insert(monitorEnvironment).values({ orgId, workspaceId: wsId, name: "production", isDefault: true }).returning();
	await db.insert(monitorEnvVar).values({ environmentId: env!.id, name: "HOST", value: ENV_VALUE });
	const [secret] = await db.insert(monitorEnvVar).values({ environmentId: env!.id, name: "TOKEN", value: null, secret: true }).returning();
	await t.deps.secrets.put("org", orgId, envSecretName(secret!.id), SECRET_VALUE);
	const mk = async (workspaceId: string, name: string, token: string) =>
		(await db.insert(flow).values({ orgId, workspaceId, name, steps: [FlowStep.parse({ id: "s1", name: STEP_NAME, method: "GET", url: PRIVATE_URL })], schedule: "5m", active: true, webhookToken: token, alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE }).returning())[0]!.id;
	flowId = await mk(wsId, FLOW_NAME, "hook-token-status-000000000001");
	flow2Id = await mk(wsId, "Search probe", "hook-token-status-000000000002");
	otherWsFlow = await mk(other!.id, "Elsewhere probe", "hook-token-status-000000000003");
	const [cron] = await db.insert(cronMonitor).values({ orgId, workspaceId: wsId, name: "Nightly export job", pingToken: "ping-token-status-0000000001", schedule: "0 3 * * *", status: "healthy", lastPingAt: new Date(), alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE }).returning();
	cronId = cron!.id;
	// A failed run two days ago, a passing one now.
	const [old] = await db.insert(flowRun).values({ flowId, workspaceId: wsId, status: "failed", triggeredBy: "schedule", startedAt: new Date(Date.now() - 2 * 86_400_000), failedStep: 0, stepCount: 1 }).returning();
	await db.insert(flowStepResult).values({ runId: old!.id, index: 0, result: stepResult("failed") });
	const [ok] = await db.insert(flowRun).values({ flowId, workspaceId: wsId, status: "passed", triggeredBy: "schedule", startedAt: new Date(Date.now() - 60_000), stepCount: 1 }).returning();
	await db.insert(flowStepResult).values({ runId: ok!.id, index: 0, result: stepResult("passed") });
});
afterAll(() => t.close());

describe("managing a page", () => {
	test("an editor creates a page and a component of the workspace's monitors; a monitor of another workspace is refused", async () => {
		const page = await json(await alex.post(`/v1/workspaces/${wsId}/status-pages`, { title: "Northport", description: "Our public services" }));
		expect(page.slug).toBe("northport");
		expect(page.published).toBe(false);
		expect(page.publicUrl).toBe(`${t.env.PUBLIC_API_URL}/status/northport`);
		pageId = page.id;
		expect((await alex.post(`/v1/status-pages/${pageId}/components`, { name: "Billing", flowIds: [otherWsFlow] })).status).toBe(400);
		const comp = await json(await alex.post(`/v1/status-pages/${pageId}/components`, { name: "Billing", flowIds: [flowId], cronIds: [cronId] }));
		expect(comp.state).toBe("operational");
		componentId = comp.id;
		await alex.post(`/v1/status-pages/${pageId}/components`, { name: "Search", flowIds: [flow2Id] });
		expect((await alex.post(`/v1/workspaces/${wsId}/status-pages`, { title: "Again", slug: "northport" })).status).toBe(409);
		expect((await alex.post(`/v1/workspaces/${wsId}/status-pages`, { title: "Reserved", slug: "confirm" })).status).toBe(400);
	});

	test("a viewer reads but cannot write; someone from another organization gets a 404 that reveals nothing", async () => {
		expect((await viewer.get(`/v1/status-pages/${pageId}`)).status).toBe(200);
		expect((await viewer.patch(`/v1/status-pages/${pageId}`, { title: "Mine" })).status).toBe(403);
		const res = await outsider.get(`/v1/status-pages/${pageId}`);
		expect(res.status).toBe(404);
		expect((await json(res)).code).toBe("status_page_not_found");
		expect((await outsider.patch(`/v1/status-components/${componentId}`, { name: "x" })).status).toBe(404);
	});
});

describe("the public page", () => {
	test("an unpublished page is a 404 everywhere", async () => {
		for (const path of ["/v1/status/northport", "/v1/status/northport/summary.json", "/v1/status/northport/feed.atom", "/v1/status/northport/badge.svg", "/status/northport"]) {
			expect((await t.request(path, { origin: null })).status).toBe(404);
		}
		expect((await t.request("/v1/status/nope", { origin: null })).status).toBe(404);
	});

	test("published, it shows components with state and 90 days of history, without signing in", async () => {
		await alex.patch(`/v1/status-pages/${pageId}`, { published: true, subscriptionsEnabled: true });
		const res = await t.request("/v1/status/northport", { origin: null });
		expect(res.status).toBe(200);
		const page = await json(res);
		expect(page.state).toBe("operational");
		const billing = page.components.find((c: { name: string }) => c.name === "Billing");
		expect(billing.state).toBe("operational");
		expect(billing.days).toHaveLength(90);
		expect(billing.days.at(-3).state).toBe("down");
		expect(billing.days.at(-1).state).toBe("operational");
		expect(billing.uptime90d).toBe(50);
		expect(page.components.find((c: { name: string }) => c.name === "Search").state).toBe("unknown");
		expect((await t.request("/v1/status/northport/summary.json", { origin: null })).status).toBe(200);
		const feed = await t.request("/v1/status/northport/feed.atom", { origin: null });
		expect(feed.headers.get("content-type")).toContain("application/atom+xml");
		const badge = await t.request("/v1/status/northport/badge.svg", { origin: null });
		expect(badge.headers.get("content-type")).toContain("image/svg+xml");
		expect(await badge.text()).toContain("operational");
	});

	test("drafts never appear; a postmortem appears only once published", async () => {
		const draft = await json(await alex.post(`/v1/status-pages/${pageId}/incidents`, { title: "Quiet draft", body: "Not yet public", published: false }));
		const live = await json(await alex.post(`/v1/status-pages/${pageId}/incidents`, { title: "Billing errors", body: "We see errors in billing.", impact: "major", componentIds: [componentId] }));
		const page = await json(await t.request("/v1/status/northport", { origin: null }));
		expect(page.incidents.map((i: { title: string }) => i.title)).toEqual(["Billing errors"]);
		expect((await t.request(`/v1/status/northport/incidents/${draft.id}`, { origin: null })).status).toBe(404);
		await alex.put(`/v1/incidents/${live.id}/postmortem`, { summary: "Internal summary" });
		expect((await json(await t.request(`/v1/status/northport/incidents/${live.id}`, { origin: null }))).incident.postmortem).toBeNull();
		await alex.post(`/v1/incidents/${live.id}/postmortem/publish`);
		expect((await json(await t.request(`/v1/status/northport/incidents/${live.id}`, { origin: null }))).incident.postmortem.summary).toBe("Internal summary");
		await alex.post(`/v1/incidents/${live.id}/updates`, { status: "resolved", body: "Fixed." });
		const after = await json(await t.request("/v1/status/northport", { origin: null }));
		expect(after.incidents).toEqual([]);
		expect(after.recent.map((i: { title: string }) => i.title)).toEqual(["Billing errors"]);
	});

	test("nothing private in any public answer: no monitor URL, step, env value, secret, or flow and cron ids and names", async () => {
		const live = (await json(await alex.get(`/v1/status-pages/${pageId}/incidents`))).incidents.find((i: { published: boolean }) => i.published);
		const paths = ["/v1/status/northport", "/v1/status/northport/history", `/v1/status/northport/incidents/${live.id}`, "/v1/status/northport/summary.json", "/v1/status/northport/feed.atom", "/v1/status/northport/badge.svg", "/status/northport", "/status/northport/history", `/status/northport/incidents/${live.id}`];
		for (const path of paths) {
			const res = await t.request(path, { origin: null });
			expect(res.status).toBe(200);
			const text = await res.text();
			for (const secret of [PRIVATE_URL, "internal-billing", STEP_NAME, ENV_VALUE, SECRET_VALUE, FLOW_NAME, "Nightly export job", flowId, flow2Id, cronId, "Quiet draft", "Internal note"]) {
				if (text.includes(secret)) throw new Error(`${path} leaks ${secret}`);
			}
		}
	});

	test("the HTML page reads without JavaScript, with its own policy and status in words", async () => {
		const res = await t.request("/status/northport", { origin: null });
		expect(res.headers.get("content-type")).toContain("text/html");
		expect(res.headers.get("content-security-policy")).toContain("style-src 'sha256-");
		expect(res.headers.get("content-security-policy")).not.toContain("script-src");
		const html = await res.text();
		expect(html).not.toContain("<script");
		expect(html).toContain("All systems operational");
		expect(html).toContain("prefers-color-scheme: dark");
		expect(html).toContain('<form class="subscribe" method="post" action="/status/northport/subscribe">');
		expect(html).toContain("Operational");
		const missing = await t.request("/status/nope", { origin: null });
		expect(missing.status).toBe(404);
		expect(await missing.text()).toContain("No status page here");
	});
});

describe("subscribers", () => {
	const confirmLink = (to: string) => t.lastEmail(to).match(/\/status\/confirm\/([\w-]+)/)?.[1];

	test("subscribing sends a confirm email; only confirmed subscribers get incident emails, each with a working unsubscribe link", async () => {
		expect((await t.request("/v1/status/northport/subscribe", { method: "POST", json: { email: "Sam@Example.com" } })).status).toBe(200);
		// The form, as a browser without JavaScript sends it from the page itself.
		const form = await t.request("/status/northport/subscribe", { method: "POST", origin: t.env.PUBLIC_API_URL, headers: { "content-type": "application/x-www-form-urlencoded" }, body: "email=pat%40example.com", ip: "10.9.9.9" });
		expect(form.status).toBe(303);
		expect(form.headers.get("location")).toBe("/status/northport?subscribe=sent#subscribe");
		const samToken = confirmLink("sam@example.com");
		expect(samToken).toBeTruthy();
		expect(confirmLink("pat@example.com")).toBeTruthy();
		// Sam confirms; Pat does not.
		const confirmed = await t.request(`/status/confirm/${samToken}`, { origin: null });
		expect(confirmed.status).toBe(200);
		expect(await confirmed.text()).toContain("Subscribed to Northport");
		expect((await t.request(`/v1/status/confirm/${samToken}`, { origin: null })).status).toBe(404);

		t.deps.mailer.drain();
		const inc = await json(await alex.post(`/v1/status-pages/${pageId}/incidents`, { title: "Search is slow", body: "Searches take long.", componentIds: [] }));
		await alex.post(`/v1/status-pages/${pageId}/incidents`, { title: "Draft only", body: "Nobody hears of this", published: false });
		await t.deps.status.tick();
		const mails = t.deps.mailer.drain();
		expect(mails.map((m) => m.to)).toEqual(["sam@example.com"]);
		expect(mails[0]!.subject).toContain("Search is slow");
		expect(mails[0]!.text).toContain(`/status/northport/incidents/${inc.id}`);
		expect(mails[0]!.headers?.["List-Unsubscribe"]).toContain("/v1/status/unsubscribe/");
		// Once only.
		await t.deps.status.tick();
		expect(t.deps.mailer.drain()).toEqual([]);

		const unsub = mails[0]!.text.match(/\/status\/unsubscribe\/([\w-]+)/)?.[1];
		const page = await t.request(`/status/unsubscribe/${unsub}`, { origin: null });
		expect(await page.text()).toContain("You are unsubscribed");
		await alex.post(`/v1/incidents/${inc.id}/updates`, { status: "monitoring", body: "Better now." });
		await t.deps.status.tick();
		expect(t.deps.mailer.drain()).toEqual([]);
	});

	test("maintenance start and end are emailed once each to confirmed subscribers", async () => {
		await t.request("/v1/status/northport/subscribe", { method: "POST", json: { email: "kim@example.com" }, ip: "10.9.9.10" });
		await t.request(`/v1/status/confirm/${confirmLink("kim@example.com")}`, { origin: null });
		// Starting now (a window created a moment after its start is still announced).
		const start = new Date(Date.now() - 30_000);
		const m = await json(await alex.post(`/v1/status-pages/${pageId}/maintenance`, { title: "Database upgrade", startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3600_000).toISOString(), componentIds: [componentId] }));
		t.deps.mailer.drain();
		expect(await t.deps.status.tick()).toMatchObject({ started: 1, sent: 1 });
		expect(t.deps.mailer.drain()[0]!.subject).toContain("Maintenance started: Database upgrade");
		const during = await json(await t.request("/v1/status/northport", { origin: null }));
		expect(during.components.find((c: { id: string }) => c.id === componentId).state).toBe("maintenance");
		expect(await t.deps.status.tick(new Date(start.getTime() + 3601_000))).toMatchObject({ ended: 1, sent: 1 });
		expect(t.deps.mailer.drain()[0]!.subject).toContain("Maintenance completed");
		expect(await t.deps.status.tick(new Date(start.getTime() + 3700_000))).toMatchObject({ started: 0, ended: 0, sent: 0 });
		const [row] = await t.deps.db.select().from(maintenanceWindow).where(eq(maintenanceWindow.id, m.id));
		expect(row!.notifiedEndAt).not.toBeNull();
	});
});

describe("auto-incidents", () => {
	test("two monitors of one page failing within 30 minutes open one draft incident; recovery proposes resolving it", async () => {
		const page = await json(await alex.post(`/v1/workspaces/${wsId}/status-pages`, { title: "Auto", autoIncidentMode: "draft" }));
		await alex.post(`/v1/status-pages/${page.id}/components`, { name: "API", flowIds: [flowId] });
		await alex.post(`/v1/status-pages/${page.id}/components`, { name: "Exports", cronIds: [cronId] });
		const alert = (kind: "flow" | "cron", id: string, event: "failing" | "late" | "recovered") =>
			t.deps.monitors.alerts.send({ orgId: page.orgId ?? "", workspaceId: wsId, monitorKind: kind, monitorId: id, monitorName: kind === "flow" ? FLOW_NAME : "Nightly export job", event, title: "t", message: "m", href: "/" });
		await alert("flow", flowId, "failing");
		await alert("cron", cronId, "late");
		let incidents = (await json(await alex.get(`/v1/status-pages/${page.id}/incidents`))).incidents;
		expect(incidents).toHaveLength(1);
		const [inc] = incidents;
		expect(inc.published).toBe(false);
		expect(inc.autoCreated).toBe(true);
		expect(inc.autoMonitorKeys.sort()).toEqual([`cron:${cronId}`, `flow:${flowId}`].sort());
		expect(inc.componentIds).toHaveLength(2);
		expect(inc.title).not.toContain(FLOW_NAME);
		expect(inc.internalNote).toContain(FLOW_NAME);
		await alert("flow", flowId, "recovered");
		expect((await json(await alex.get(`/v1/incidents/${inc.id}`))).resolveProposedAt).toBeNull();
		await alert("cron", cronId, "recovered");
		incidents = (await json(await alex.get(`/v1/status-pages/${page.id}/incidents`))).incidents;
		expect(incidents).toHaveLength(1);
		expect(incidents[0].resolveProposedAt).not.toBeNull();
		expect(incidents[0].status).not.toBe("resolved");
		// The draft is nowhere public, even once the page is published.
		await alex.patch(`/v1/status-pages/${page.id}`, { published: true });
		expect((await json(await t.request(`/v1/status/${page.slug}`, { origin: null }))).incidents).toEqual([]);
		// A person confirms.
		const resolved = await json(await alex.patch(`/v1/incidents/${inc.id}`, { status: "resolved" }));
		expect(resolved.resolvedAt).not.toBeNull();
		expect(resolved.resolveProposedAt).toBeNull();
	});
});

describe("AI drafts", () => {
	test("refused while the runner is offline; a ready draft reaches the postmortem only when a person applies chosen fields", async () => {
		const inc = await json(await alex.post(`/v1/status-pages/${pageId}/incidents`, { title: "Checkout outage", body: "Checkout fails." }));
		const res = await alex.post(`/v1/incidents/${inc.id}/drafts`, { kind: "postmortem" });
		expect(res.status).toBe(409);
		expect((await viewer.post(`/v1/incidents/${inc.id}/drafts`, { kind: "postmortem" })).status).toBe(403);

		// Evidence is collected with the workspace's secrets masked: the runner masked them in step results, and a sealed
		// one is masked again by a runner (`vault.redact`, apps/runner/src/vault.test.ts). The API opens none (decision 22),
		// not even this one, stored before the vault.
		const [row] = await t.deps.db.select().from(flow).where(eq(flow.id, flowId));
		expect(row).toBeTruthy();
		const incidentRow = (await t.deps.status.incident(inc.id))!;
		const page = (await t.deps.status.page(pageId))!;
		const secrets = await t.deps.status.drafts.workspaceSecrets(page.orgId, wsId);
		expect(secrets).toEqual([]);
		const collected = await t.deps.status.drafts.collect({ ...incidentRow, startedAt: new Date(Date.now() - 3 * 86_400_000) });
		expect(collected.some((e) => e.sourceType === "step_result")).toBe(true);
		const { normalizeEvidence } = await import("../lib/status/evidence.ts");
		const { items, contentHash } = normalizeEvidence(collected);
		const stored = JSON.stringify(items);
		expect(stored).not.toContain(SECRET_VALUE);
		expect(stored).not.toContain("responseBody");

		const [ev] = await t.deps.db.insert(incidentEvidence).values({ incidentId: inc.id, contentHash, items }).returning();
		const [draft] = await t.deps.db
			.insert(incidentDraft)
			.values({ incidentId: inc.id, evidenceId: ev!.id, kind: "postmortem", status: "ready", draft: { observations: [{ text: "Billing failed", citations: ["ev1"] }], hypotheses: [], summary: "Checkout failed for an hour.", rootCause: "A bad deploy." }, requestedBy: alex.id })
			.returning();
		const detail = await json(await viewer.get(`/v1/incident-drafts/${draft!.id}`));
		expect(detail.evidence.length).toBeGreaterThan(0);
		expect((await t.deps.db.select().from(incidentPostmortem).where(eq(incidentPostmortem.incidentId, inc.id))).length).toBe(0);
		expect((await alex.post(`/v1/incident-drafts/${draft!.id}/apply`, { fields: ["lessons"] })).status).toBe(400);
		const applied = await json(await alex.post(`/v1/incident-drafts/${draft!.id}/apply`, { fields: ["summary"] }));
		expect(applied.status).toBe("applied");
		const pm = await json(await alex.get(`/v1/incidents/${inc.id}/postmortem`));
		expect(pm.summary).toBe("Checkout failed for an hour.");
		expect(pm.rootCause).toBeNull();
		expect(pm.published).toBe(false);
		expect(pm.markdown).toContain("## Summary");
		expect((await alex.post(`/v1/incident-drafts/${draft!.id}/apply`, { fields: ["rootCause"] })).status).toBe(409);
	});
});
