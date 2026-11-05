/**
 * Hosting domains and who may serve apps (docs/hosting.md): tenant isolation
 * on domains, the TXT record with the token issued for that runner, URLs only
 * under a verified domain, the daily recheck and its grace period, and that
 * official hosting: who an official runner hosts for, its cap per org, and
 * that the edge runs no apps.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { RunnerHosting } from "@yard/shared/contract";
import type { HostingSettings, LinkMessage } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { appConfig, container, containerRepo, hostedInstance, hostingDomain, notification, org as orgTable, repo, runner, workspace } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let bea: TestUser;
let root: TestUser;
let orgA: string;
let orgB: string;
/** What each domain's `_yard-verify` TXT lookup answers. */
const dns = new Map<string, string[]>();
/** What `hosting.configure` told each connected runner. */
const configured = new Map<string, HostingSettings[]>();

/** A connected runner that speaks hosting and records what it is told. */
function connect(runnerId: string) {
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req") return;
			if (message.method === "hosting.configure") configured.set(runnerId, [...(configured.get(runnerId) ?? []), message.params as HostingSettings]);
			const p = message.params as HostingSettings;
			const result = message.method === "hosting.configure" ? { enabled: p.enabled, docker: true, proxy: "up", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null } : { ok: true };
			queueMicrotask(() => void t.deps.links.receive(runnerId, { type: "rpc.res", id: message.id, ok: true, result }));
		},
		close() {
			t.deps.links.detach(runnerId, socket);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities: { os: "linux", arch: "x64", hostname: "fake", cpus: 1, memBytes: 1, docker: "27", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 } }, version: "0.30.0", instance: "fake", protocol: 3 });
}

async function codeFor(who: TestUser): Promise<string> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		await who.post("/v1/admin/claim/request");
		return log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
	} finally {
		log.mockRestore();
	}
}

const runnerIn = async (who: TestUser, org: string, name: string) => (await body(await who.post(`/v1/orgs/${org}/runners`, { name }))).runner.id as string;
const setHosting = (who: TestUser, org: string, id: string, json: Record<string, unknown>) => who.put(`/v1/orgs/${org}/runners/${id}/hosting`, { enabled: true, ...json });
const verify = async (who: TestUser, org: string, id: string) => (await body(await who.post(`/v1/orgs/${org}/runners/${id}/hosting/verify`, {}))) as RunnerHosting;
const txtOf = (h: RunnerHosting) => h.domain!.records.find((r) => r.type === "TXT")!.value!;

beforeAll(async () => {
	t = await createTestApp({ PUBLIC_API_URL: "https://api.yard.dev", PUBLIC_WEB_URL: "https://yard.dev" });
	t.deps.hosting.domains.resolveTxt = async (name) => (dns.get(name) ?? []).map((v) => [v]);
	root = await t.signUp("root@yard.dev");
	await root.post("/v1/admin/claim", { code: await codeFor(root) });
	alex = await t.signUp("alex@northport.dev");
	bea = await t.signUp("bea@elsewhere.dev");
	orgA = (await body(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	orgB = (await body(await bea.post("/v1/orgs", { name: "Elsewhere" }))).id;
});
afterAll(() => t.close());

describe("domain ownership", () => {
	let a1: string;
	let b1: string;

	test("a new domain is pending, with the TXT record for this runner's token and the records that point at the server", async () => {
		a1 = await runnerIn(alex, orgA, "a-hosting");
		const res = await setHosting(alex, orgA, a1, { domain: "Apps.Example.com", tls: "http01" });
		expect(res.status).toBe(200);
		const h = (await body(res)) as RunnerHosting;
		expect(h.domain).toMatchObject({ domain: "apps.example.com", status: "pending", method: null });
		expect(h.domain!.records.map((r) => [r.type, r.name])).toEqual([
			["TXT", "_yard-verify.apps.example.com"],
			["A", "apps.example.com"],
			["A", "*.apps.example.com"],
		]);
		expect(txtOf(h)).toMatch(/^yard-verify=[0-9a-f]{32}$/);
	});

	test("Verify needs the record with the token issued for this runner", async () => {
		b1 = await runnerIn(bea, orgB, "b-hosting");
		// B claims a domain no one has verified: pending claims never block each other.
		const b = (await body(await setHosting(bea, orgB, b1, { domain: "shared.dev" }))) as RunnerHosting;
		const a = (await body(await setHosting(alex, orgA, a1, { domain: "shared.dev" }))) as RunnerHosting;
		expect(a.domain!.status).toBe("pending");
		// A's token in DNS does not verify B's claim, and the reverse.
		dns.set("_yard-verify.shared.dev", [txtOf(a)]);
		expect((await verify(bea, orgB, b1)).domain).toMatchObject({ status: "pending", lastError: expect.stringContaining("none says") });
		dns.set("_yard-verify.shared.dev", [txtOf(b)]);
		expect((await verify(bea, orgB, b1)).domain).toMatchObject({ status: "verified", method: "txt" });
		// Verifying took the domain from A's pending claim.
		const [aRow] = (await t.deps.db.select().from(hostingDomain).where(eq(hostingDomain.runnerId, a1))).filter((d) => d.domain === "shared.dev");
		expect(aRow).toMatchObject({ domain: "shared.dev", status: "failed" });
	});

	test("org B cannot claim a domain org A verified, nor a parent or a subdomain of it (409 domain_taken)", async () => {
		const a = (await body(await setHosting(alex, orgA, a1, { domain: "apps.example.com" }))) as RunnerHosting;
		dns.set("_yard-verify.apps.example.com", [txtOf(a)]);
		expect((await verify(alex, orgA, a1)).domain!.status).toBe("verified");
		for (const domain of ["apps.example.com", "example.com", "eu.apps.example.com"]) {
			const res = await setHosting(bea, orgB, b1, { domain });
			expect([domain, res.status, ((await res.json()) as { code: string }).code]).toEqual([domain, 409, "domain_taken"]);
		}
		// Nor by publishing the record later: a claim slipped in before A verified still cannot verify after.
		const [bRow] = await t.deps.db
			.insert(hostingDomain)
			.values({ runnerId: b1, domain: "eu.apps.example.com", token: "f".repeat(32) })
			.returning();
		dns.set("_yard-verify.eu.apps.example.com", ["yard-verify=" + "f".repeat(32)]);
		expect((await t.deps.hosting.domains.verify(bRow!)).status).toBe("pending");
		// A runner of the same org may use a subdomain of its own org's domain.
		const a2 = await runnerIn(alex, orgA, "a-hosting-2");
		expect((await setHosting(alex, orgA, a2, { domain: "eu.apps.example.com" })).status).toBe(200);
	});

	test("Yard's own domain and its parents cannot be claimed, nor something that is no domain", async () => {
		for (const domain of ["yard.dev", "api.yard.dev", "not a domain", "dev", "a..b.dev"]) expect([domain, (await setHosting(alex, orgA, a1, { domain })).status]).toEqual([domain, 400]);
	});

	test("org B never serves apps on A's domain: a forced domain without a verified row of its own is not used", async () => {
		await t.deps.db.update(runner).set({ hostingDomain: "apps.example.com" }).where(eq(runner.id, b1));
		const [row] = await t.deps.db.select().from(runner).where(eq(runner.id, b1));
		expect(await t.deps.hosting.usableDomain(row!)).toBeNull();
		expect((await t.deps.hosting.settingsFor(row!)).domain).toBeNull();
	});
});

describe("URLs only under a verified domain", () => {
	test("a pending domain never produces app URLs; once verified, apps get them and the runner is told", async () => {
		const id = await runnerIn(alex, orgA, "urls-01");
		connect(id);
		const h = (await body(await setHosting(alex, orgA, id, { domain: "preview.northport.dev" }))) as RunnerHosting;
		expect(configured.get(id)!.at(-1)).toMatchObject({ enabled: true, domain: null });

		const db = t.deps.db;
		const [ws] = await db.insert(workspace).values({ orgId: orgA, slug: "site", name: "Site", status: "ready", appsRunnerId: id, createdBy: alex.id }).returning();
		const [rp] = await db.insert(repo).values({ orgId: orgA, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
		const [ctr] = await db.insert(container).values({ workspaceId: ws!.id, slug: "menu", title: "Menu", instructions: "Menu", status: "draft" }).returning();
		await db.insert(containerRepo).values({ containerId: ctr!.id, repoId: rp!.id, mode: "worktree", branch: "yard/menu", base: "origin/main" });
		await db.insert(appConfig).values({ scope: "workspace", orgId: orgA, workspaceId: ws!.id, repoId: rp!.id, name: "web", spec: { kind: "service", start: "bun start", ports: [{ name: "web", port: 3000, protocol: "http", public: true }] } as never });

		const pending = await t.deps.apps.envFor(ctr!, { repo: "atlas", name: "web" });
		expect(pending.env.PUBLIC_URL).toBeUndefined();
		expect((await t.deps.apps.view(ctr!)).runsOn).toMatchObject({ id, domain: null });

		dns.set("_yard-verify.preview.northport.dev", [txtOf(h)]);
		expect((await verify(alex, orgA, id)).domain!.status).toBe("verified");
		expect(configured.get(id)!.at(-1)).toMatchObject({ enabled: true, domain: "preview.northport.dev" });
		const verified = await t.deps.apps.envFor(ctr!, { repo: "atlas", name: "web" });
		expect(verified.env.PUBLIC_URL).toBe("https://web-menu-atlas.preview.northport.dev");
	});

	test("a domain whose record went away goes back to pending after 3 failed daily checks; its routes stop after the grace period", async () => {
		const id = await runnerIn(alex, orgA, "lapse-01");
		connect(id);
		const h = (await body(await setHosting(alex, orgA, id, { domain: "lapse.northport.dev" }))) as RunnerHosting;
		dns.set("_yard-verify.lapse.northport.dev", [txtOf(h)]);
		await verify(alex, orgA, id);
		dns.delete("_yard-verify.lapse.northport.dev");
		const day = 24 * 3600_000;
		let now = Date.now();
		const row = async () => (await t.deps.db.select().from(hostingDomain).where(eq(hostingDomain.domain, "lapse.northport.dev")))[0]!;
		for (let i = 1; i <= 3; i++) {
			now += day + 1000;
			// The check is due a day after the last one.
			await t.deps.db.update(hostingDomain).set({ lastCheckedAt: new Date(now - day - 1) }).where(eq(hostingDomain.domain, "lapse.northport.dev"));
			await t.deps.hosting.domains.recheck(now);
			if (i < 3) expect(await row()).toMatchObject({ status: "verified", failedChecks: i });
		}
		const lapsed = await row();
		expect(lapsed.status).toBe("pending");
		expect(lapsed.graceUntil!.getTime()).toBeGreaterThan(Date.now() + 6 * day);
		// Inside the grace period the domain still serves; the org's admins were told.
		const [r] = await t.deps.db.select().from(runner).where(eq(runner.id, id));
		expect(await t.deps.hosting.usableDomain(r!)).toBe("lapse.northport.dev");
		expect((await t.deps.db.select().from(notification).where(eq(notification.userId, alex.id))).some((n) => n.title.includes("lapse.northport.dev"))).toBe(true);
		// Past it, it does not: the runner is configured without it, so its routes go.
		await t.deps.db.update(hostingDomain).set({ graceUntil: new Date(Date.now() - 60_000), lastCheckedAt: new Date() }).where(eq(hostingDomain.id, lapsed.id));
		expect(await t.deps.hosting.usableDomain(r!)).toBeNull();
		await t.deps.hosting.domains.recheck();
		expect(configured.get(id)!.at(-1)).toMatchObject({ domain: null });
		// The record back: verified again.
		dns.set("_yard-verify.lapse.northport.dev", [txtOf(h)]);
		expect((await verify(alex, orgA, id)).domain!.status).toBe("verified");
	});
});

describe("official hosting", () => {
	let official: string;
	let noHosting: string;

	test("an instance admin turns hosting on for an official runner, and it is the last fallback for an org without hosting", async () => {
		official = (await body(await root.post("/v1/admin/runners", { name: "official-01" }))).runner.id as string;
		connect(official);
		const on = await root.put(`/v1/admin/runners/${official}/hosting`, { enabled: true, maxAppsPerOrg: 2 });
		expect(on.status).toBe(200);
		expect(((await body(on)) as RunnerHosting).maxAppsPerOrg).toBe(2);
		noHosting = (await body(await bea.post("/v1/orgs", { name: "No hosting" }))).id as string;
		const [ws] = await t.deps.db.insert(workspace).values({ orgId: noHosting, slug: "w", name: "W", status: "ready", createdBy: bea.id }).returning();
		expect((await t.deps.apps.hostingRunnerFor(ws!))?.id).toBe(official);
		// Listed as a choice, as an official runner, and a workspace may pick it.
		const settings = await body(await bea.get(`/v1/workspaces/${ws!.id}/apps/settings`));
		expect((settings.runners as { id: string; kind: string }[]).find((r) => r.id === official)?.kind).toBe("official");
		expect((await bea.put(`/v1/workspaces/${ws!.id}/apps/settings`, { runnerId: official })).status).toBe(200);
		// An org runner with hosting comes first.
		const own = await runnerIn(bea, noHosting, "own-hosting");
		connect(own);
		await setHosting(bea, noHosting, own, {});
		const [ws2] = await t.deps.db.insert(workspace).values({ orgId: noHosting, slug: "w2", name: "W2", status: "ready", createdBy: bea.id }).returning();
		expect((await t.deps.apps.hostingRunnerFor(ws2!))?.id).toBe(own);
	});

	test("a workspace on an official runner runs its apps there; a pro one hosts only for paid plans", async () => {
		const pro = (await body(await root.post("/v1/admin/runners", { name: "official-pro", tier: "pro" }))).runner.id as string;
		connect(pro);
		expect((await root.put(`/v1/admin/runners/${pro}/hosting`, { enabled: true })).status).toBe(200);
		const freeOrg = (await body(await bea.post("/v1/orgs", { name: "Free plan" }))).id as string;
		const [onIt] = await t.deps.db.insert(workspace).values({ orgId: freeOrg, slug: "on", name: "On", status: "ready", runnerId: pro, createdBy: bea.id }).returning();
		expect((await t.deps.apps.hostingRunnerFor(onIt!))?.id).toBe(pro);
		const [elsewhere] = await t.deps.db.insert(workspace).values({ orgId: freeOrg, slug: "off", name: "Off", status: "ready", appsRunnerId: pro, createdBy: bea.id }).returning();
		expect((await t.deps.apps.hostingRunnerFor(elsewhere!))?.id).not.toBe(pro);
		expect((await bea.put(`/v1/workspaces/${elsewhere!.id}/apps/settings`, { runnerId: pro })).status).toBe(404);
		await t.deps.db.update(orgTable).set({ plan: "team" }).where(eq(orgTable.id, freeOrg));
		expect((await t.deps.apps.hostingRunnerFor(elsewhere!))?.id).toBe(pro);
	});

	test("the per-org cap refuses a start beyond it, and the edge refuses a runner that runs apps", async () => {
		const [ws] = await t.deps.db.insert(workspace).values({ orgId: noHosting, slug: "capped", name: "Capped", status: "ready", appsRunnerId: official, createdBy: bea.id }).returning();
		const [rp] = await t.deps.db.insert(repo).values({ orgId: noHosting, slug: "site", name: "site", fullName: "nh/site", cloneUrl: "https://example.test/site.git" } as never).returning();
		for (const name of ["a", "b"]) await t.deps.db.insert(hostedInstance).values({ workspaceId: ws!.id, repoId: rp!.id, appName: name, runnerId: official, subdomain: `${name}-capped`, state: "running" });
		const [row] = await t.deps.db.select().from(runner).where(eq(runner.id, official));
		const room = (apps: string[]) => (t.deps.apps as unknown as { assertOrgRoom(ctx: unknown, h: unknown, a: unknown[]): Promise<void> }).assertOrgRoom({ ws, instances: [] }, row, apps.map((name) => ({ repoId: rp!.id, name })));
		const full = await room(["c"]).catch((err: { code?: string }) => err.code);
		expect(full).toBe("official_hosting_full");
		// Another org is not counted against this one.
		const [other] = await t.deps.db.insert(workspace).values({ orgId: orgB, slug: "other-capped", name: "Other", status: "ready", createdBy: bea.id }).returning();
		expect(await (t.deps.apps as unknown as { assertOrgRoom(ctx: unknown, h: unknown, a: unknown[]): Promise<void> }).assertOrgRoom({ ws: other, instances: [] }, row, [{ repoId: rp!.id, name: "c" }])).toBeUndefined();
		const edge = await root.put(`/v1/admin/runners/${official}/hosting/edge`, { edge: true });
		expect(edge.status).toBe(409);
		expect(((await edge.json()) as { code: string }).code).toBe("edge_has_apps");
	});

	test("a team app of one org on an official runner opens only for people of that org", async () => {
		const [ws] = await t.deps.db.insert(workspace).values({ orgId: noHosting, slug: "team-app", name: "Team", status: "ready", createdBy: bea.id }).returning();
		const [rp] = await t.deps.db.insert(repo).values({ orgId: noHosting, slug: "team", name: "team", fullName: "nh/team", cloneUrl: "https://example.test/team.git" } as never).returning();
		const host = "web-team.apps.official.test";
		await t.deps.db.insert(hostedInstance).values({ workspaceId: ws!.id, repoId: rp!.id, appName: "web", runnerId: official, subdomain: "web-team", state: "running", urls: [{ port: "http", host, url: `https://${host}`, visibility: "team" }] as never });
		// Alex is in another org: the host is refused as if it did not exist.
		const refused = await alex.post("/v1/hosted/auth/ticket", { url: `https://${host}/` });
		expect(refused.status).toBe(404);
		// Bea's org owns the workspace: a ticket, and the official runner accepts it for that host only.
		const ok = await bea.post("/v1/hosted/auth/ticket", { url: `https://${host}/` });
		expect(ok.status).toBe(200);
		const { ticket } = (await body(ok)) as { ticket: string };
		expect(await t.deps.apps.checkTicket(ticket, host, official)).toMatchObject({ userId: bea.id });
		expect(await t.deps.apps.checkTicket(ticket, "other.apps.official.test", official)).toBeNull();
	});

	test("the per-org cap is for official runners only", async () => {
		const id = await runnerIn(alex, orgA, "no-cap");
		const res = await setHosting(alex, orgA, id, { maxAppsPerOrg: 3 });
		expect(res.status).toBe(400);
	});

	test("a hosting-only runner is never chosen for a new workspace", async () => {
		const id = await runnerIn(alex, orgA, "only-hosting");
		await setHosting(alex, orgA, id, { acceptsWorkspaces: false });
		const res = await alex.post(`/v1/orgs/${orgA}/workspaces`, { name: "Nope", runnerId: id });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("runner_hosting_only");
	});

	test("an instance admin can vouch for an official runner's domain without DNS, and it is audited", async () => {
		const created = await body(await root.post("/v1/admin/runners", { name: "edge-01" }));
		const edge = created.runner.id as string;
		expect((await root.put(`/v1/admin/runners/${edge}/hosting/edge`, { edge: true })).status).toBe(200);
		expect((await root.put(`/v1/admin/runners/${edge}/hosting`, { enabled: true, domain: "yrd.example", tls: "dns01", acceptsWorkspaces: false })).status).toBe(200);
		const vouched = (await body(await root.post(`/v1/admin/runners/${edge}/hosting/domain/vouch`, {}))) as RunnerHosting;
		expect(vouched).toMatchObject({ edge: true, acceptsWorkspaces: false, domain: { status: "verified", method: "admin" } });
		// Org admins cannot.
		expect((await alex.post(`/v1/admin/runners/${edge}/hosting/domain/vouch`, {})).status).toBe(403);
		const audit = (await body(await root.get("/v1/admin/audit"))) as { events: { action: string }[] };
		expect(audit.events.some((e) => e.action === "hosting.domain_vouched")).toBe(true);
		// The edge's names are the edge's to give out: no runner claims them as its own domain.
		const claimed = await setHosting(alex, orgA, await runnerIn(alex, orgA, "edge-squatter"), { domain: "web.yrd.example" });
		expect(claimed.status).toBe(400);
	});
});

describe("the listen address", () => {
	test("set in Yard, it is saved, sent to the runner and kept when a later save leaves it out; null gives it back to the runner", async () => {
		const id = await runnerIn(alex, orgA, "behind-coolify");
		connect(id);
		const set = (await body(await setHosting(alex, orgA, id, { listen: "127.0.0.1:8443", publicSubdomains: true }))) as RunnerHosting;
		expect(set.listen).toBe("127.0.0.1:8443");
		expect(configured.get(id)!.at(-1)!.listen).toBe("127.0.0.1:8443");
		const kept = (await body(await setHosting(alex, orgA, id, { tls: "off" }))) as RunnerHosting;
		expect(kept.listen).toBe("127.0.0.1:8443");
		const cleared = (await body(await setHosting(alex, orgA, id, { listen: null }))) as RunnerHosting;
		expect(cleared.listen).toBeNull();
		expect(configured.get(id)!.at(-1)!.listen).toBeNull();
	});

	test("anything but host:port is refused", async () => {
		const id = await runnerIn(alex, orgA, "bad-listen");
		for (const listen of ["8443", "127.0.0.1", "127.0.0.1:70000", "http://x:1"]) expect([listen, (await setHosting(alex, orgA, id, { listen })).status]).toEqual([listen, 400]);
		expect((await setHosting(alex, orgA, id, { listen: "[::1]:8443" })).status).toBe(200);
	});
});
