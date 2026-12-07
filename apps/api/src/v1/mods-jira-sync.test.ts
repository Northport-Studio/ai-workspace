/**
 * The Jira mod's sync (`mods/jira`, `jira.poll` every 5 min and **Sync Jira now**): pages through Jira Cloud's
 * `GET /rest/api/3/search/jql` from a cursor kept per workspace, and saves issues through the same `jira.upsert` the
 * webhook uses, so both paths keep one `jira.issue` per key and an older update never overwrites a newer one.
 *
 * The workspace's computer is faked: `mods.http` answers `/myself`, and `mods.script` runs `mods/jira/scripts/sync.ts`
 * in this process with `fetch` stubbed. The responses are `__fixtures__/jira/`, shaped as Atlassian documents them
 * (`SearchAndReconcileResults`: `issues`, `nextPageToken`, `isLast`; `/myself` with `timeZone`).
 */
import { createHmac } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { ModRunResult, ModWebhookCreated, StoredEntityList } from "@yard/shared/contract";
import { fillSecrets } from "@yard/shared/mod";
import { sync, type SyncInput } from "../../../../mods/jira/scripts/sync.ts";
import { runner, workspace } from "../db/schema/index.ts";
import { getKv } from "../lib/mods/catalog.ts";
import { findMod } from "../lib/mods/catalog.ts";
import { reportBroken } from "../lib/mods/report.ts";
import { runModAction, runModSystem } from "../lib/mods/runner.ts";
import { processPendingWebhooks, runDueSchedules } from "../lib/mods/webhooks.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const FIXTURES = join(import.meta.dir, "__fixtures__/jira");
const fixture = (name: string) => Bun.file(join(FIXTURES, name)).text();

describe("the Jira mod's sync", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	let wsId: string;
	let orgId: string;
	/** What Jira answers next to a search, in order. */
	let answers: (() => Promise<Response>)[] = [];
	const searches: { url: URL; auth: string | null }[] = [];
	const slept: number[] = [];
	let clock = Date.parse("2026-12-07T12:00:00Z");

	const json = async <T>(res: Response | Promise<Response>) => {
		const r = await res;
		if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
		return (await r.json()) as T;
	};
	const page = (name: string) => async () => new Response(await fixture(name), { status: 200, headers: { "content-type": "application/json" } });
	type Issue = StoredEntityList["entities"][number];
	const issues = async () => (await json<StoredEntityList>(alex.get(`${base}/entities?kind=jira.issue&limit=50`))).entities;
	const byKey = async () => new Map((await issues()).map((e) => [(e.components.Link?.data as { externalId: string }).externalId, e]));
	const title = (e: Issue | undefined) => (e?.components.Title?.data as { text: string } | undefined)?.text;
	const status = (e: Issue | undefined) => e?.components.Status?.data as { state: string; label: string } | undefined;
	const syncState = async () => (await getKv(t.deps.db, { orgId, modId: "jira", scope: "org", userId: alex.id }, `sync:${wsId}`))?.value as { cursor: string | null; waitUntil: string | null } | null;
	const poll = async () => {
		const entry = await findMod(t.deps.db, { orgId, workspaceId: wsId, userId: alex.id }, "jira");
		return runModSystem(t.deps, { place: { orgId, workspaceId: wsId, userId: alex.id, projectId: null }, by: alex.id, entry, system: "jira.poll", trigger: "every 5 min", args: {} });
	};
	const result = (run: ModRunResult) => run.result as { fetched: number; pages: number; more: boolean; made: number; set: number; skipped: number; cursor: string; waitUntil: string | null; jql: string | null };
	const hook = (id: string, issue: unknown, secret: string) => {
		const body = JSON.stringify({ webhookEvent: "jira:issue_updated", issue });
		return t.request(`/v1/hooks/${id}`, { method: "POST", body, headers: { "content-type": "application/json", "x-hub-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } });
	};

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
		// Alex turns it on for the workspace: the schedule runs as him, with his key.
		await json(alex.put(`${base}/mods/jira/enabled`, { scope: "workspace", enabled: true }));
		for (const [who, email, token] of [[alex, "alex@northport.dev", "tok-alex"], [mia, "mia@northport.dev", "tok-mia"]] as const) {
			await json(who.put(`${base}/mods/jira/secrets/JIRA_EMAIL`, { scope: "person", value: email }));
			await json(who.put(`${base}/mods/jira/secrets/JIRA_TOKEN`, { scope: "person", value: token }));
		}
		t.deps.links.isOnline = () => true;
		// A script with network access runs only on a computer that keeps it to the listed hosts.
		t.deps.links.version = () => "0.66.0";
		const stubFetch = async (url: string, init: RequestInit) => {
			searches.push({ url: new URL(url), auth: new Headers(init.headers).get("authorization") });
			const next = answers.shift();
			if (!next) throw new Error(`no answer queued for ${url}`);
			return next();
		};
		t.deps.links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
			if (method === "mods.http") return { status: 200, headers: { "content-type": "application/json" }, body: await fixture("myself.json"), truncated: false, ms: 3 };
			if (method !== "mods.script") throw new Error(`unexpected ${method}`);
			const p = params as { run: string; input: string; plainSecrets: Record<string, string> };
			expect(p.run).toBe("scripts/sync.ts");
			const input = JSON.parse(fillSecrets(p.input, p.plainSecrets)) as SyncInput;
			try {
				const out = await sync(input, { fetch: stubFetch, now: () => clock, sleep: async (ms) => void slept.push(ms) });
				return { code: 0, stdout: JSON.stringify(out), stderr: "", truncated: false, timedOut: false, ms: 5 };
			} catch (err) {
				return { code: 1, stdout: "", stderr: (err as Error).message, truncated: false, timedOut: false, ms: 5 };
			}
		}) as typeof t.deps.links.call;

		const entry = await findMod(t.deps.db, { orgId, workspaceId: wsId, userId: alex.id }, "jira");
		expect(entry.checked.problems).toEqual([]);
		const site = await runModAction(t.deps, { place: { orgId, workspaceId: wsId, userId: alex.id, projectId: null }, by: alex.id, action: "jira.site", args: { site: "northport.atlassian.net", projects: "shop, ops", transition: "31" }, approved: true, canWrite: true });
		expect(site.status).toBe("done");
	});
	afterAll(() => t.close());
	beforeEach(() => {
		answers = [];
		searches.length = 0;
		slept.length = 0;
	});

	test("the first run backfills 30 days, page by page with nextPageToken, as the person who turned it on", async () => {
		answers = [page("search-backfill-page-1.json"), page("search-backfill-page-2.json")];
		expect(await runDueSchedules(t.deps)).toBe(1);

		expect(searches).toHaveLength(2);
		const [first, second] = searches;
		expect(first!.url.origin + first!.url.pathname).toBe("https://northport.atlassian.net/rest/api/3/search/jql");
		expect(first!.url.searchParams.get("jql")).toBe('project in ("SHOP", "OPS") AND updated >= -30d ORDER BY updated ASC');
		expect(first!.url.searchParams.get("fields")).toBe("summary,status,updated");
		expect(first!.url.searchParams.get("maxResults")).toBe("100");
		expect(first!.url.searchParams.has("nextPageToken")).toBe(false);
		expect(second!.url.searchParams.get("nextPageToken")).toBe("CAEaAggD");
		expect(second!.url.searchParams.get("jql")).toBe(first!.url.searchParams.get("jql"));
		expect(first!.auth).toBe(`Basic ${Buffer.from("alex@northport.dev:tok-alex").toString("base64")}`);

		const keyed = await byKey();
		expect([...keyed.keys()].sort()).toEqual(["SHOP-12", "SHOP-13", "SHOP-14"]);
		expect(title(keyed.get("SHOP-13"))).toBe("SHOP-13 Refunds show twice");
		expect(status(keyed.get("SHOP-13"))).toMatchObject({ state: "indeterminate", label: "In Progress" });
		expect(keyed.get("SHOP-14")!.components.Link?.data).toMatchObject({ service: "jira", url: "https://northport.atlassian.net/rest/api/3/issue/10014", syncedAt: "2026-12-07T10:15:30.123Z" });
		expect(await syncState()).toEqual({ cursor: "2026-12-07T10:15:30.123Z", waitUntil: null });
	});

	test("the next run starts from the cursor, in the Jira user's time zone, and skips what is not newer", async () => {
		answers = [page("search-changed.json")];
		const run = await poll();
		expect(run.status).toBe("done");
		// 10:15:30Z less 2 minutes' overlap, in Australia/Sydney (UTC+11 in December).
		expect(searches[0]!.url.searchParams.get("jql")).toBe('project in ("SHOP", "OPS") AND updated >= "2026/12/07 21:13" ORDER BY updated ASC');
		expect(result(run)).toMatchObject({ fetched: 2, pages: 1, more: false, made: 0, set: 1, skipped: 1, cursor: "2026-12-07T10:40:12.000Z" });
		const keyed = await byKey();
		expect(keyed.size).toBe(3);
		expect(title(keyed.get("SHOP-12"))).toBe("SHOP-12 Checkout breaks on Safari 17");
		expect(status(keyed.get("SHOP-12"))).toMatchObject({ state: "done", label: "Done" });
		expect(run.steps.find((s) => s.type === "create")?.note).toBe("jira.issue × 2: 0 made, 1 set, 1 not newer");
	});

	test("a webhook and the sync keep one issue, and an older update never overwrites a newer one", async () => {
		const made = await json<ModWebhookCreated>(alex.post(`${base}/mods/jira/webhooks`, { system: "jira.inbound", scope: "workspace" }));
		const jiraStatus = (name: string, key: string) => ({ name, statusCategory: { key } });
		// The webhook brings SHOP-13 newer than the search will (11:30 against 11:00), and SHOP-15 older (10:50 against 11:05).
		await hook(made.webhook.id, { key: "SHOP-13", self: "https://northport.atlassian.net/rest/api/3/issue/10013", fields: { summary: "Refunds show twice (EU only)", updated: "2026-12-07T11:30:00.000+0000", status: jiraStatus("Done", "done") } }, made.secret!);
		await hook(made.webhook.id, { key: "SHOP-15", self: "https://northport.atlassian.net/rest/api/3/issue/10015", fields: { summary: "Search ignores accents (old)", updated: "2026-12-07T10:50:00.000+0000", status: jiraStatus("To Do", "new") } }, made.secret!);
		expect(await processPendingWebhooks(t.deps)).toBe(2);

		answers = [page("search-stale.json")];
		const run = await poll();
		expect(result(run)).toMatchObject({ made: 0, set: 1, skipped: 1 });
		const keyed = await byKey();
		expect(keyed.size).toBe(4);
		expect(title(keyed.get("SHOP-13"))).toBe("SHOP-13 Refunds show twice (EU only)");
		expect(status(keyed.get("SHOP-13"))).toMatchObject({ state: "done" });
		expect(title(keyed.get("SHOP-15"))).toBe("SHOP-15 Search ignores accents");

		// The same webhook delivered again, late, after the sync: still one, and still the newer.
		await hook(made.webhook.id, { key: "SHOP-15", self: "https://northport.atlassian.net/rest/api/3/issue/10015", fields: { summary: "Search ignores accents (old)", updated: "2026-12-07T10:50:00.000+0000", status: jiraStatus("To Do", "new") } }, made.secret!);
		expect(await processPendingWebhooks(t.deps)).toBe(1);
		expect(title((await byKey()).get("SHOP-15"))).toBe("SHOP-15 Search ignores accents");
		expect((await issues()).length).toBe(4);
	});

	test("Sync Jira now runs at once with the person's own key", async () => {
		answers = [page("search-empty.json")];
		const run = await runModAction(t.deps, { place: { orgId, workspaceId: wsId, userId: mia.id, projectId: null }, by: mia.id, action: "jira.sync", args: {}, approved: true, canWrite: true });
		expect(run.status).toBe("done");
		expect(searches[0]!.auth).toBe(`Basic ${Buffer.from("mia@northport.dev:tok-mia").toString("base64")}`);
		expect(result(run)).toMatchObject({ fetched: 0, made: 0, cursor: "2026-12-07T11:05:00.000Z" });
	});

	test("a 401 fails the run, keeps the cursor, and Report broken points at the token", async () => {
		const before = await syncState();
		answers = [async () => new Response(await fixture("unauthorized.txt"), { status: 401, headers: { "content-type": "text/plain" } })];
		const run = await poll();
		expect(run.status).toBe("failed");
		expect(run.error).toContain("401 Unauthorized");
		expect(await syncState()).toEqual(before);

		const entry = await findMod(t.deps.db, { orgId, workspaceId: wsId, userId: alex.id }, "jira");
		const report = await reportBroken(t.deps, { orgId, workspaceId: wsId, userId: alex.id }, entry, { run: run.runId });
		expect(report.diagnosis.cause).toBe("expired_key");
		expect(report.diagnosis.fixes.filter((f) => f.kind === "secret").map((f) => [f.secret, f.setupStep])).toEqual([
			["JIRA_EMAIL", 3],
			["JIRA_TOKEN", 4],
		]);
	});

	test("a 429 is waited out when short; a long one keeps waitUntil and the next run waits", async () => {
		const limited = (after: string) => async () => new Response(await fixture("rate-limited.json"), { status: 429, headers: { "content-type": "application/json", "retry-after": after } });
		answers = [limited("5"), page("search-empty.json")];
		const short = await poll();
		expect(short.status).toBe("done");
		expect(slept).toEqual([5000]);
		expect(searches).toHaveLength(2);

		const cursor = (await syncState())!.cursor;
		answers = [limited("600")];
		const long = await poll();
		expect(long.status).toBe("done");
		const waitUntil = new Date(clock + 600_000).toISOString();
		expect(result(long)).toMatchObject({ more: true, waitUntil });
		expect(await syncState()).toEqual({ cursor, waitUntil });

		searches.length = 0;
		const waiting = await poll();
		expect(waiting.status).toBe("done");
		expect(searches).toHaveLength(0);
		expect(result(waiting)).toMatchObject({ fetched: 0, waitUntil });

		clock += 601_000;
		answers = [page("search-empty.json")];
		expect((await poll()).status).toBe("done");
		expect(searches).toHaveLength(1);
		expect(await syncState()).toEqual({ cursor, waitUntil: null });
	});
});
