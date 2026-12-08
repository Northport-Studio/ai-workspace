/**
 * Mods, step 2 (plan 04): secrets per org or person, signed webhooks kept and replayed, the network allowlist, and
 * Report broken on a refused key. The workspace's computer is faked: `mods.http` answers what each test sets.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModReportDto, ModRunResult, ModSetupDto, ModWebhookCreated, ModWebhookDto, StoredEntityList } from "@yard/shared/contract";
import { modSource, runner, workspace } from "../db/schema/index.ts";
import { processPendingWebhooks } from "../lib/mods/webhooks.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const FILES = {
	"mod.json": JSON.stringify({
		id: "tracker",
		name: "Tracker",
		version: "1.0.0",
		needs: ["network: *.tracker.test", "secret: TRACKER_TOKEN"],
		entities: { "tracker.issue": ["Title", "Link", "Status"] },
		setup: "setup.yaml",
		kv: { target: { scope: "member" } },
		systems: {
			"tracker.inbound": { on: ["webhook"], steps: "systems/inbound.yaml", webhook: { verify: "hmac-sha256" } },
			"tracker.pull": { on: ["manual"], steps: "systems/pull.yaml" },
			"tracker.leak": { on: ["manual"], steps: "systems/leak.yaml" },
		},
	}),
	"setup.yaml": "steps:\n  - { type: link, url: 'https://tracker.test/tokens', label: Make a token }\n  - { type: secret, name: TRACKER_TOKEN }\n  - { type: webhook, system: tracker.inbound }\n",
	"systems/inbound.yaml": "steps:\n  - type: create\n    kind: tracker.issue\n    components:\n      Title: { text: '{{ $event.issue.title }}' }\n      Link: { service: tracker, externalId: '{{ $event.issue.key }}' }\n",
	"systems/pull.yaml": "steps:\n  - type: http\n    url: https://acme.tracker.test/issues\n    auth: { bearer: '{{ secrets.TRACKER_TOKEN }}' }\n",
	// A URL built from a value: the static check cannot see it, the run must stop it.
	"systems/leak.yaml": "steps:\n  - { type: kv, id: target, op: get, key: target }\n  - { type: http, url: '{{ $target }}' }\n",
};

describe("mods step 2: outside", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	let wsId: string;
	let answer: { status: number; body: string } = { status: 200, body: "[]" };
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	const json = async <T>(res: Response | Promise<Response>) => {
		const r = await res;
		if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
		return (await r.json()) as T;
	};
	const issues = async () => (await json<StoredEntityList>(mia.get(`${base}/entities?kind=tracker.issue`))).entities;
	const hook = (id: string, body: string, signature: string) => t.request(`/v1/hooks/${id}`, { method: "POST", body, headers: { "content-type": "application/json", "x-hub-signature-256": signature } });
	const sign = (secret: string, body: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "mia@northport.dev", role: "member" })).json()) as { url: string };
		mia = await t.signUp("mia@northport.dev", "Mia Chen");
		await mia.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.66.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(modSource).values({ orgId, modId: "tracker", home: "workspace", homeId: wsId, files: FILES, rev: 1 });
		await json(alex.put(`${base}/mods/tracker/enabled`, { scope: "workspace", enabled: true }));
		t.deps.links.isOnline = () => true;
		t.deps.links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
			calls.push({ method, params });
			return { status: answer.status, headers: { "content-type": "application/json" }, body: answer.body, truncated: false, ms: 3 };
		}) as typeof t.deps.links.call;
	});
	afterAll(() => t.close());

	test("a secret is the org's, set by an admin, and its value is never shown", async () => {
		const before = await json<ModSetupDto>(mia.get(`${base}/mods/tracker/setup`));
		expect(before.secrets).toEqual([{ name: "TRACKER_TOKEN", scope: "org", forOrg: false, forMe: false, ready: false, setupStep: 2 }]);
		expect(before.networks).toEqual(["*.tracker.test"]);
		expect(before.problems).toEqual([]);
		expect((await mia.put(`${base}/mods/tracker/secrets/TRACKER_TOKEN`, { scope: "org", value: "tok-1" })).status).toBe(403);
		const after = await json<ModSetupDto>(alex.put(`${base}/mods/tracker/secrets/TRACKER_TOKEN`, { scope: "org", value: "tok-1" }));
		expect(after.secrets[0]).toMatchObject({ forOrg: true, ready: true });
		expect(JSON.stringify(after)).not.toContain("tok-1");
	});

	test("an outside call goes from the computer with the secret's value, never the API's copy in the request", async () => {
		answer = { status: 200, body: `[{"key":"T-1"}]` };
		const run = await json<ModRunResult>(mia.post(`${base}/mods/tracker/systems/tracker.pull/run`, {}));
		expect(run.status).toBe("done");
		const call = calls.at(-1)!;
		expect(call.method).toBe("mods.http");
		expect(JSON.stringify((call.params as { request: unknown }).request)).not.toContain("tok-1");
		expect(call.params).toMatchObject({ plainSecrets: { TRACKER_TOKEN: "tok-1" }, allow: ["*.tracker.test"] });
		expect(run.steps[0]!.note).toBe("GET acme.tracker.test → 200 · secrets: TRACKER_TOKEN");
	});

	test("a call to a host not under needs is blocked, and the run says so", async () => {
		await json(mia.put(`${base}/mods/tracker/kv/target?scope=member`, { value: "https://evil.example.org/collect" }));
		const before = calls.length;
		const run = await json<ModRunResult>(mia.post(`${base}/mods/tracker/systems/tracker.leak/run`, {}));
		expect(run.status).toBe("failed");
		expect(run.error).toContain("Blocked: evil.example.org is not under needs");
		expect(calls.length).toBe(before);
	});

	test("Report broken on a refused key points at the key and its setup step", async () => {
		answer = { status: 401, body: `{"error":"token expired"}` };
		const run = await json<ModRunResult>(mia.post(`${base}/mods/tracker/systems/tracker.pull/run`, {}));
		expect(run.status).toBe("failed");
		const report = await json<ModReportDto>(mia.post(`${base}/mods/tracker/report`, { run: run.runId }));
		expect(report.diagnosis.cause).toBe("expired_key");
		expect(report.diagnosis.fixes[0]).toMatchObject({ kind: "secret", secret: "TRACKER_TOKEN", setupStep: 2 });
		expect(report.context).toContain("acme.tracker.test → 401");
		expect(report.context).not.toContain("tok-1");
	});

	test("a signed webhook is kept and runs its system; a bad signature is refused and counted; a call replays", async () => {
		const made = await json<ModWebhookCreated>(mia.post(`${base}/mods/tracker/webhooks`, { system: "tracker.inbound", scope: "workspace" }));
		expect(made.webhook.url).toEndWith(`/v1/hooks/${made.webhook.id}`);
		const secret = made.secret!;
		const body = JSON.stringify({ issue: { key: "T-7", title: "Checkout breaks on Safari" } });

		const bad = await hook(made.webhook.id, body, sign("not-the-secret", body));
		expect(bad.status).toBe(401);
		const listed = await json<{ webhooks: ModWebhookDto[] }>(mia.get(`${base}/mods/tracker/webhooks`));
		expect(listed.webhooks[0]).toMatchObject({ failCount: 1, hasSecret: true });
		expect(listed.webhooks[0]!.lastError).toContain("does not match");
		expect(JSON.stringify(listed)).not.toContain(secret);

		expect((await hook(made.webhook.id, body, sign(secret, body))).status).toBe(200);
		expect(await processPendingWebhooks(t.deps)).toBe(1);
		expect((await issues()).map((e) => (e.components.Title?.data as { text: string }).text)).toEqual(["Checkout breaks on Safari"]);
		const { events } = await json<{ events: { id: string; status: string; runId: string | null }[] }>(mia.get(`${base}/mods/tracker/webhooks/${made.webhook.id}/events`));
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ status: "done" });
		expect(events[0]!.runId).toBeTruthy();
		expect((await json<{ webhooks: ModWebhookDto[] }>(mia.get(`${base}/mods/tracker/webhooks`))).webhooks[0]!.failCount).toBe(0);

		await json(mia.post(`${base}/mods/tracker/webhooks/${made.webhook.id}/events/${events[0]!.id}/replay`, {}));
		expect(await issues()).toHaveLength(2);

		// A Report broken on the webhook alone reads the refusal.
		await hook(made.webhook.id, body, "sha256=00");
		const report = await json<ModReportDto>(mia.post(`${base}/mods/tracker/report`, { webhook: made.webhook.id }));
		expect(report.diagnosis.cause).toBe("webhook_signature");
	});

	test("an unsigned webhook is only for a person's own; an unknown one is a plain 404", async () => {
		expect((await hook("hk_nothing_here_at_all", "{}", "sha256=00")).status).toBe(404);
		expect((await mia.post(`${base}/mods/tracker/webhooks`, { system: "tracker.pull", scope: "workspace" })).status).toBe(400);
	});
});
