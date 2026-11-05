/**
 * Promoting a runner to official (docs/runner.md, Promoting a runner): who may submit and confirm, the refusals,
 * and what the conversion does to the row, its link, its workspaces, its apps and its domains.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { Runner, RunnerHosting, RunnerPromotion, RunnerPromotionResult } from "@yard/shared/contract";
import type { HostingSettings, LinkMessage } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { auditEvent, container, hostedInstance, hostingDomain, notification, org, publishedPort, repo, runner, runnerDeviceChange, user, workspace } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { RunnerPromotions } from "../lib/runner-promotion.ts";

let t: TestApp;
/** An instance admin who is also an admin of Northport. */
let root: TestUser;
/** Another instance admin, in no org. */
let ops: TestUser;
/** Not an instance admin. */
let alex: TestUser;
let orgA: string;
/** The close codes each connected runner's socket got. */
const closed = new Map<string, number[]>();
const dns = new Map<string, string[]>();

function connect(runnerId: string) {
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req") return;
			const p = message.params as HostingSettings;
			const result = message.method === "hosting.configure" ? { enabled: p.enabled, docker: true, proxy: "up", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null } : { ok: true };
			queueMicrotask(() => void t.deps.links.receive(runnerId, { type: "rpc.res", id: message.id, ok: true, result }));
		},
		close(code: number) {
			closed.set(runnerId, [...(closed.get(runnerId) ?? []), code]);
			t.deps.links.detach(runnerId, socket, code);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities: { os: "linux", arch: "x64", hostname: "fake", cpus: 1, memBytes: 1, docker: "27", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 } }, version: "0.30.0", instance: "fake", protocol: 3 });
}

async function claim(who: TestUser) {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		await who.post("/v1/admin/claim/request");
		const code = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
		await who.post("/v1/admin/claim", { code });
	} finally {
		log.mockRestore();
	}
}

const code = async (res: Response) => ((await res.json()) as { code: string }).code;
const orgRunner = async (name: string) => (await body(await root.post(`/v1/orgs/${orgA}/runners`, { name }))).runner.id as string;
const submit = (id: string, json: Record<string, unknown> = {}) => root.post(`/v1/orgs/${orgA}/runners/${id}/promotion`, json);
const confirm = (who: TestUser, p: string, json: Record<string, unknown>) => who.post(`/v1/admin/runner-promotions/${p}/confirm`, { tier: "standard", hosting: "keep", releaseDomains: [], ...json });
const row = async (id: string) => (await t.deps.db.select().from(runner).where(eq(runner.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp({ PUBLIC_API_URL: "https://api.yard.dev", PUBLIC_WEB_URL: "https://yard.dev" });
	t.deps.hosting.domains.resolveTxt = async (name) => (dns.get(name) ?? []).map((v) => [v]);
	root = await t.signUp("root@yard.dev");
	await claim(root);
	ops = await t.signUp("ops@yard.dev");
	await t.deps.db.update(user).set({ isAdmin: true }).where(eq(user.id, ops.id));
	alex = await t.signUp("alex@northport.dev");
	orgA = (await body(await root.post("/v1/orgs", { name: "Northport" }))).id;
});
afterAll(() => t.close());

describe("submitting", () => {
	test("only an instance admin submits; refusals for an official runner, an open request and a device change", async () => {
		const id = await orgRunner("submit-me");
		// Not an instance admin: 403, before anything about the runner is said.
		expect((await alex.post(`/v1/orgs/${orgA}/runners/${id}/promotion`, {})).status).toBe(403);
		const res = await submit(id, { tier: "pro", note: "Our big box" });
		expect(res.status).toBe(200);
		const p = (await body(res)) as RunnerPromotion;
		expect(p).toMatchObject({ runner: { id }, from: { scope: "org", org: { id: orgA } }, tier: "pro", hosting: "keep", note: "Our big box" });
		// The org's list says it waits.
		const listed = (await body(await root.get(`/v1/orgs/${orgA}/runners`))).runners as Runner[];
		expect(listed.find((r) => r.id === id)?.promotion).toMatchObject({ id: p.id, state: "open", requestedBy: { id: root.id } });
		const again = await submit(id);
		expect(again.status).toBe(409);
		expect(await code(again)).toBe("promotion_open");
		// Withdrawn, it can be submitted again.
		expect((await root.delete(`/v1/orgs/${orgA}/runners/${id}/promotion`)).status).toBe(200);
		expect((await submit(id)).status).toBe(200);

		const official = (await body(await root.post("/v1/admin/runners", { name: "already" }))).runner.id as string;
		// An official runner is not the org's: not found under it, and refused as already official underneath.
		expect((await submit(official)).status).toBe(404);
		const refusal = await new RunnerPromotions(t.deps).submit(await row(official), root.id, { tier: "standard", hosting: "keep", releaseDomains: [] }).catch((err: { status?: number; code?: string }) => [err.status, err.code]);
		expect(refusal).toEqual([409, "already_official"]);

		const moved = await orgRunner("moved-machine");
		await t.deps.db.insert(runnerDeviceChange).values({ runnerId: moved, publicKey: "pk", machineIdHash: "m", hostname: "other", os: "linux", arch: "x64", lastSeenAt: new Date() });
		const device = await submit(moved);
		expect(device.status).toBe(409);
		expect(await code(device)).toBe("device_change_pending");
	});

	test("an instance admin submits their own personal runner", async () => {
		const personal = (await body(await root.post("/v1/me/runners", { name: "root-laptop" }))).runner.id as string;
		const res = await root.post(`/v1/me/runners/${personal}/promotion`, {});
		expect(res.status).toBe(200);
		expect(((await body(res)) as RunnerPromotion).from).toMatchObject({ scope: "personal", owner: { id: root.id } });
		// Someone else's personal runner is not theirs: 404.
		expect((await ops.post(`/v1/me/runners/${personal}/promotion`, {})).status).toBe(404);
	});
});

describe("deciding", () => {
	test("decline leaves the runner as it was and closes the request; it is audited", async () => {
		const id = await orgRunner("declined");
		const p = (await body(await submit(id))) as RunnerPromotion;
		const before = await row(id);
		expect((await ops.post(`/v1/admin/runner-promotions/${p.id}/decline`, {})).status).toBe(200);
		expect(await row(id)).toEqual(before);
		const again = await confirm(ops, p.id, {});
		expect(again.status).toBe(409);
		expect(await code(again)).toBe("promotion_closed");
		const actions = (await t.deps.db.select({ action: auditEvent.action }).from(auditEvent).where(eq(auditEvent.targetId, id))).map((a) => a.action);
		expect(actions).toEqual(expect.arrayContaining(["runner.promotion_requested", "runner.promotion_declined"]));
	});

	test("the submitter confirms their own request: the same row is official, token and workspaces kept, the link dropped to reconnect", async () => {
		const id = await orgRunner("big-box");
		connect(id);
		const [ws] = await t.deps.db.insert(workspace).values({ orgId: orgA, slug: "on-big-box", name: "On it", status: "ready", runnerId: id, createdBy: root.id }).returning();
		const before = await row(id);
		const p = (await body(await submit(id))) as RunnerPromotion;
		expect(p.preview).toMatchObject({ workspaces: 1, orgs: [{ id: orgA, workspaces: 1 }], nameTaken: false });
		const overview = await body(await root.get("/v1/admin/overview"));
		expect(overview.runners.pendingPromotions).toBeGreaterThan(0);
		const res = await confirm(root, p.id, { tier: "pro" });
		expect(res.status).toBe(200);
		const after = await row(id);
		expect(after).toMatchObject({ scope: "official", orgId: null, ownerId: null, tier: "pro", tokenHash: before.tokenHash, devicePublicKey: before.devicePublicKey });
		// Dropped with a code it reconnects on, never "token rejected" (4003).
		expect(closed.get(id)).toEqual([4000]);
		expect((await t.deps.db.select().from(workspace).where(eq(workspace.id, ws!.id)))[0]!.runnerId).toBe(id);
		const [event] = await t.deps.db.select().from(auditEvent).where(and(eq(auditEvent.targetId, id), eq(auditEvent.action, "runner.promotion_confirmed")));
		expect(event!.payload).toMatchObject({ selfConfirmed: true, tier: "pro", hosting: "keep" });
		// Gone from the org's own runners, listed as official.
		const listed = (await body(await root.get(`/v1/orgs/${orgA}/runners`))).runners as Runner[];
		expect(listed.find((r) => r.id === id)?.kind).toBe("official-pro");
		const admin = (await body(await root.get("/v1/admin/runners"))).runners as (Runner & { org: unknown })[];
		expect(admin.find((r) => r.id === id)).toMatchObject({ kind: "official-pro", org: null });
		// Another org (paid) can place a workspace on it now; a free one cannot.
		const other = (await body(await ops.post("/v1/orgs", { name: "Elsewhere" }))).id as string;
		expect((await ops.post(`/v1/orgs/${other}/workspaces`, { name: "Free", runnerId: id })).status).toBe(403);
		await t.deps.db.update(org).set({ plan: "team" }).where(eq(org.id, other));
		// The machine reconnects (the real runner does after the drop) and is offered to the paid org.
		connect(id);
		const paid = await ops.post(`/v1/orgs/${other}/workspaces`, { name: "Paid", runnerId: id });
		expect(paid.status).toBe(200);
		// The former org's admins are told.
		const told = await t.deps.db.select().from(notification).where(eq(notification.title, "Runner big-box is official now"));
		expect(told.length).toBeGreaterThan(0);
	});

	test("a name an official runner has is refused until the admin renames it", async () => {
		await root.post("/v1/admin/runners", { name: "clash" });
		const id = await orgRunner("clash");
		const p = (await body(await submit(id))) as RunnerPromotion;
		expect(p.preview.nameTaken).toBe(true);
		const refused = await confirm(ops, p.id, {});
		expect(refused.status).toBe(409);
		expect(await code(refused)).toBe("name_taken");
		const ok = await confirm(ops, p.id, { name: "clash-2" });
		expect(ok.status).toBe(200);
		expect((await row(id)).name).toBe("clash-2");
	});
});

describe("hosting on conversion", () => {
	/** An org runner with hosting, two verified domains, a running app, a pointer and a published port. */
	async function hostingRunner(name: string) {
		const id = await orgRunner(name);
		connect(id);
		await root.put(`/v1/orgs/${orgA}/runners/${id}/hosting`, { enabled: true, domain: `${name}.northport.dev` });
		await root.post(`/v1/orgs/${orgA}/runners/${id}/hosting/domains`, { domain: `${name}-b.northport.dev` });
		for (const d of await t.deps.db.select().from(hostingDomain).where(eq(hostingDomain.runnerId, id))) await t.deps.hosting.domains.markVerified(d);
		const [ws] = await t.deps.db.insert(workspace).values({ orgId: orgA, slug: `${name}-ws`, name, status: "ready", appsRunnerId: id, createdBy: root.id }).returning();
		const [rp] = await t.deps.db.insert(repo).values({ orgId: orgA, slug: `${name}-site`, name: "site", fullName: `n/${name}`, cloneUrl: "https://example.test/s.git" } as never).returning();
		await t.deps.db.insert(hostedInstance).values({ workspaceId: ws!.id, repoId: rp!.id, appName: "web", runnerId: id, subdomain: "web", state: "running", urls: [{ port: "http", host: `web-${name}.${name}.northport.dev`, url: `https://web-${name}.${name}.northport.dev`, visibility: "team" }] as never });
		return { id, ws: ws!.id };
	}

	test("keep: apps keep running, kept domains become the instance's, a released one can be claimed again by the org", async () => {
		const { id, ws } = await hostingRunner("keepbox");
		const p = (await body(await submit(id, { releaseDomains: ["keepbox-b.northport.dev"] }))) as RunnerPromotion;
		expect(p.preview).toMatchObject({ runningApps: 1, domains: expect.arrayContaining([{ domain: "keepbox.northport.dev", status: "verified" }]) });
		const result = (await body(await confirm(ops, p.id, { releaseDomains: ["keepbox-b.northport.dev"] }))) as RunnerPromotionResult;
		expect(result).toMatchObject({ hosting: "keep", stoppedApps: 0, keptDomains: ["keepbox.northport.dev"], releasedDomains: ["keepbox-b.northport.dev"] });
		const [inst] = await t.deps.db.select().from(hostedInstance).where(eq(hostedInstance.runnerId, id));
		expect(inst!.state).toBe("running");
		expect((await t.deps.db.select().from(workspace).where(eq(workspace.id, ws)))[0]!.appsRunnerId).toBe(id);
		const r = await row(id);
		expect(r).toMatchObject({ hostingEnabled: true, hostingDomain: "keepbox.northport.dev" });
		// The workspace's apps still run there under the kept domain (official hosting).
		const [wsRow] = await t.deps.db.select().from(workspace).where(eq(workspace.id, ws));
		expect((await t.deps.apps.hostingRunnerFor(wsRow!))?.id).toBe(id);
		const h = (await body(await root.get(`/v1/admin/runners/${id}/hosting`))) as RunnerHosting;
		expect(h.domains.map((d) => [d.domain, d.status])).toEqual([["keepbox.northport.dev", "verified"]]);
		// The released domain is free: the org claims it on another runner.
		const next = await orgRunner("keepbox-next");
		expect((await root.put(`/v1/orgs/${orgA}/runners/${next}/hosting`, { enabled: true, domain: "keepbox-b.northport.dev" })).status).toBe(200);
	});

	test("off: apps stop with data kept, pointers cleared, domains and published ports removed", async () => {
		const { id, ws } = await hostingRunner("offbox");
		const [ctrRow] = await t.deps.db.insert(container).values({ workspaceId: ws, slug: "p", title: "P", instructions: "P", status: "draft" }).returning();
		await t.deps.db.insert(publishedPort).values({ containerId: ctrRow!.id, workspaceId: ws, runnerId: id, port: 3000, label: "p", domain: "offbox.northport.dev", host: "p-3000.offbox.northport.dev" });
		const p = (await body(await submit(id, { hosting: "off" }))) as RunnerPromotion;
		expect(p.preview).toMatchObject({ runningApps: 1, publishedPorts: 1 });
		const result = (await body(await confirm(ops, p.id, { hosting: "off" }))) as RunnerPromotionResult;
		expect(result).toMatchObject({ hosting: "off", stoppedApps: 1, keptDomains: [] });
		expect(result.releasedDomains.sort()).toEqual(["offbox-b.northport.dev", "offbox.northport.dev"]);
		const [inst] = await t.deps.db.select().from(hostedInstance).where(eq(hostedInstance.runnerId, id));
		expect(inst!.state).toBe("stopped");
		expect((await t.deps.db.select().from(workspace).where(eq(workspace.id, ws)))[0]!.appsRunnerId).toBeNull();
		expect(await t.deps.db.select().from(hostingDomain).where(eq(hostingDomain.runnerId, id))).toEqual([]);
		expect(await t.deps.db.select().from(publishedPort).where(eq(publishedPort.runnerId, id))).toEqual([]);
		expect(await row(id)).toMatchObject({ scope: "official", hostingEnabled: false, hostingDomain: null });
	});

	test("edge: refused while it runs apps, and while another runner is the edge; otherwise it becomes the edge", async () => {
		const { id } = await hostingRunner("edgebox");
		const p = (await body(await submit(id, { hosting: "edge" }))) as RunnerPromotion;
		const busy = await confirm(ops, p.id, { hosting: "edge" });
		expect(busy.status).toBe(409);
		expect(await code(busy)).toBe("edge_has_apps");
		await t.deps.db.update(hostedInstance).set({ state: "stopped" }).where(eq(hostedInstance.runnerId, id));
		const ok = await confirm(ops, p.id, { hosting: "edge" });
		expect(ok.status).toBe(200);
		expect(await row(id)).toMatchObject({ scope: "official", hostingEdge: true, hostingEnabled: true, acceptsWorkspaces: false });
		// A second edge is refused.
		const { id: other } = await hostingRunner("edgebox2");
		await t.deps.db.update(hostedInstance).set({ state: "stopped" }).where(eq(hostedInstance.runnerId, other));
		const q = (await body(await submit(other, { hosting: "edge" }))) as RunnerPromotion;
		expect(q.preview.edgeTaken).toBe(true);
		const taken = await confirm(ops, q.id, { hosting: "edge" });
		expect(taken.status).toBe(409);
		expect(await code(taken)).toBe("edge_taken");
	});
});
