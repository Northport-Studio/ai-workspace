/**
 * Publishing a port of a project's box (docs/previews.md, Publishing a port): who may (any member, Team or Public; not
 * a viewer; another org sees nothing), where (the box's runner with hosting, its domains and the edge), the names it
 * refuses (an app's host, another port's, a reserved or taken edge label, the org's label limit), the team sign-in on
 * that runner only, the edge learning the label, and what unpublishes it (a person, the runner, closing the project).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { PreviewPorts, PublishedPort } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { container, hostedInstance, hostingDomain, publicHost, publishedPort, repo, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let vic: TestUser;
let outsider: TestUser;
let ctrId: string;
let runnerId: string;
let edgeId: string;
/** What the API asked runners, in order. */
const calls: { runner: string; method: string; params: any }[] = [];
/** What the box listens on. */
let listening = [{ port: 5173, address: "127.0.0.1", pid: 42, ancestors: [7], command: "vite --port 5173" }, { port: 6006, address: "0.0.0.0", pid: 50, ancestors: [7], command: "storybook dev -p 6006" }];

const caps = { os: "linux", arch: "x64", hostname: "fake", cpus: 1, memBytes: 1, docker: "27", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 } } as const;
const until = async (ok: () => boolean, what: string) => {
	const end = Date.now() + 3000;
	while (!ok()) {
		if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(10);
	}
};
const ports = async (who: TestUser) => body<PreviewPorts>(await who.get(`/v1/containers/${ctrId}/previews`));
const publish = (who: TestUser, port: number, json: Record<string, unknown>) => who.put(`/v1/containers/${ctrId}/previews/${port}/publish`, { visibility: "team", until: "process", ...json });

beforeAll(async () => {
	t = await createTestApp({ PUBLIC_API_URL: "https://api.yard.dev", PUBLIC_WEB_URL: "https://yard.dev" });
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await body<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	for (const [email, name] of [["hannah@northport.dev", "Hannah Berg"], ["vic@northport.dev", "Vic Lane"]] as const) {
		const invite = await body<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email, role: "member" }));
		const who = await t.signUp(email, name);
		await who.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		if (email.startsWith("hannah")) hannah = who;
		else vic = who;
	}
	outsider = await t.signUp("bea@elsewhere.dev");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });

	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "hetzner-fsn1", tokenHash: "h-1", version: "0.39.0", capabilities: caps, hostingEnabled: true, hostingDomain: "apps.northport.dev", hostingPublicSubdomains: true } as never).returning();
	runnerId = r!.id;
	await db.insert(hostingDomain).values({ runnerId, domain: "apps.northport.dev", token: "t".repeat(32), status: "verified", method: "admin", verifiedAt: new Date() });
	const [edge] = await db.insert(runner).values({ scope: "official", name: "edge", tokenHash: "h-edge", version: "0.39.0", capabilities: caps, hostingEnabled: true, hostingEdge: true, hostingDomain: "yrd.test" } as never).returning();
	edgeId = edge!.id;
	await db.insert(hostingDomain).values({ runnerId: edgeId, domain: "yrd.test", token: "e".repeat(32), status: "verified", method: "admin", verifiedAt: new Date() });
	const [ws] = await db.insert(workspace).values({ orgId, slug: "landing", name: "Landing", status: "ready", runnerId, createdBy: alex.id }).returning();
	await db.insert(workspaceMember).values({ workspaceId: ws!.id, userId: hannah.id, role: "editor" });
	await db.insert(workspaceMember).values({ workspaceId: ws!.id, userId: vic.id, role: "viewer" });
	const [ctr] = await db.insert(container).values({ workspaceId: ws!.id, slug: "landing", title: "Landing page refresh", instructions: "", status: "ready", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	// An app already holds `web-landing.apps.northport.dev`, and its edge label.
	const [rp] = await db.insert(repo).values({ orgId, slug: "site", name: "site", fullName: "northport/site", cloneUrl: "https://example.test/site.git" } as never).returning();
	await db.insert(hostedInstance).values({ containerId: ctrId, repoId: rp!.id, appName: "web", runnerId, subdomain: "web-landing", state: "running", urls: [{ port: "http", host: "web-landing.apps.northport.dev", url: "https://web-landing.apps.northport.dev", visibility: "team" }] as never });
	await db.insert(publicHost).values({ label: "web-held", orgId, containerId: ctrId, repoId: rp!.id, appName: "web", port: "http" });

	links.isOnline = () => true;
	links.version = () => "0.39.0";
	links.capabilities = () => caps as never;
	links.call = (async (id: string, method: string, params: any) => {
		calls.push({ runner: id, method, params });
		if (method === "preview.ports") return { running: true, ports: listening };
		return { ok: true };
	}) as never;
});
afterAll(() => t.close());

describe("who may publish", () => {
	test("the list says where a member can publish: the box's runner, its domain and the edge, with proposals", async () => {
		const res = await ports(hannah);
		expect(res.publishing).toMatchObject({ possible: true, runner: { name: "hetzner-fsn1", domains: ["apps.northport.dev"], edgeDomain: "yrd.test" } });
		const p = res.ports.find((x) => x.port === 5173)!;
		const edgeLabel = p.proposals[1]!.label;
		expect(p.published).toBeNull();
		expect(p.proposals[0]).toEqual({ label: "landing-5173", domain: "apps.northport.dev", edge: false });
		expect(p.proposals[1]).toMatchObject({ domain: "yrd.test", edge: true, label: expect.stringMatching(/^landing-5173-[a-z2-9]{8}$/) });
		// Stable: the next read proposes the same edge name.
		expect((await ports(hannah)).ports.find((x) => x.port === 5173)!.proposals[1]!.label).toBe(edgeLabel);
	});

	test("a viewer is told why not and cannot publish; another org sees nothing", async () => {
		expect((await ports(vic)).publishing).toMatchObject({ possible: false, reason: "viewer" });
		expect((await publish(vic, 5173, { label: "landing-5173", domain: "apps.northport.dev" })).status).toBe(403);
		expect((await publish(outsider, 5173, { label: "landing-5173", domain: "apps.northport.dev" })).status).toBe(404);
		expect((await outsider.get(`/v1/containers/${ctrId}/previews`)).status).toBe(404);
	});

	test("a member (not only an admin) publishes as Public; the runner gets the route", async () => {
		const res = await publish(hannah, 5173, { label: "landing-5173", domain: "apps.northport.dev", visibility: "public" });
		expect(res.status).toBe(200);
		const p = await body<PublishedPort>(res);
		expect(p).toMatchObject({ host: "landing-5173.apps.northport.dev", url: "https://landing-5173.apps.northport.dev", visibility: "public", until: "process", edge: false, runner: { name: "hetzner-fsn1" }, publishedBy: { name: "Hannah Berg" }, command: "vite --port 5173" });
		expect(calls.at(-1)).toMatchObject({ runner: runnerId, method: "preview.publish", params: { host: "landing-5173.apps.northport.dev", container: "landing", port: 5173, pid: 42, visibility: "public", edge: false } });
		expect((await ports(alex)).ports.find((x) => x.port === 5173)!.published?.host).toBe("landing-5173.apps.northport.dev");
	});

	test("a port nothing listens on cannot be published", async () => {
		const res = await publish(hannah, 3000, { label: "landing-3000", domain: "apps.northport.dev" });
		expect([res.status, (await body(res)).code]).toEqual([409, "not_listening"]);
	});
});

describe("names", () => {
	test("an app's host, another port's host and the runner's own names are refused", async () => {
		for (const [label, code] of [["web-landing", "host_taken"], ["landing-5173", "host_taken"], ["yard", "invalid_label"]] as const) {
			const res = await publish(hannah, 6006, { label, domain: "apps.northport.dev" });
			expect([label, res.status, (await body(res)).code]).toEqual([label, label === "yard" ? 400 : 409, code]);
		}
		expect((await publish(hannah, 6006, { label: "x", domain: "elsewhere.test" })).status).toBe(400);
	});

	test("on the edge: a reserved word, a brand and an app's label are refused; the org's label limit is said", async () => {
		for (const [label, status] of [["admin", 400], ["my-google-site", 400], ["web-held", 409]] as const) {
			const res = await publish(hannah, 6006, { label, domain: "yrd.test" });
			expect([label, res.status]).toEqual([label, status]);
		}
		const limits = await t.deps.hosting.limits();
		await t.deps.hosting.setLimits({ orgLabels: 1 });
		const res = await publish(hannah, 6006, { label: "storybook-6006", domain: "yrd.test" });
		expect([res.status, (await body(res)).code]).toEqual([409, "label_limit"]);
		await t.deps.hosting.setLimits({ orgLabels: limits.orgLabels });
	});

	test("an edge name is a public_host label the edge learns, and forgets on unpublish", async () => {
		calls.length = 0;
		const res = await publish(hannah, 6006, { label: "storybook-6006", domain: "yrd.test", until: "box" });
		expect(res.status).toBe(200);
		expect(await body(res)).toMatchObject({ host: "storybook-6006.yrd.test", edge: true, visibility: "team", until: "box" });
		await until(() => calls.some((c) => c.method === "edge.labels" && c.params.set.some((l: { label: string }) => l.label === "storybook-6006")), "the edge to learn the label");
		calls.length = 0;
		expect((await hannah.delete(`/v1/containers/${ctrId}/previews/6006/publish`)).status).toBe(204);
		expect(calls.some((c) => c.method === "preview.unpublish")).toBe(true);
		await until(() => calls.some((c) => c.method === "edge.labels" && !c.params.set.some((l: { label: string }) => l.label === "storybook-6006")), "the edge to forget it");
		// The label stays the port's: publishing again proposes it.
		const p = (await ports(hannah)).ports.find((x) => x.port === 6006)!;
		expect(p.proposals[0]).toEqual({ label: "storybook-6006", domain: "yrd.test", edge: true });
	});
});

describe("sign-in and lifetime", () => {
	test("a team port's ticket is good on its runner only, and not after it is unpublished", async () => {
		await publish(hannah, 6006, { label: "storybook-6006", domain: "apps.northport.dev", visibility: "team" });
		const { ticket } = await t.deps.apps.mintTicket(alex.id, "https://storybook-6006.apps.northport.dev/");
		expect(await t.deps.apps.checkTicket(ticket, "storybook-6006.apps.northport.dev", runnerId)).toEqual({ userId: alex.id });
		expect(await t.deps.apps.checkTicket(ticket, "storybook-6006.apps.northport.dev", edgeId)).toBeNull();
		await expect(t.deps.apps.mintTicket(outsider.id, "https://storybook-6006.apps.northport.dev/")).rejects.toThrow();
		await hannah.delete(`/v1/containers/${ctrId}/previews/6006/publish`);
		expect(await t.deps.apps.checkTicket(ticket, "storybook-6006.apps.northport.dev", runnerId)).toBeNull();
	});

	test("the runner dropping a port (its process ended) unpublishes it", async () => {
		const [row] = await t.deps.db.select().from(publishedPort).where(eq(publishedPort.host, "landing-5173.apps.northport.dev"));
		// As the link hands a runner's event to its handlers.
		for (const handler of (t.deps.links as unknown as { eventHandlers: Map<string, ((runner: string, p: unknown) => Promise<void>)[]> }).eventHandlers.get("preview.unpublished") ?? []) await handler(runnerId, { id: row!.id, reason: "process_ended" });
		const [after] = await t.deps.db.select().from(publishedPort).where(eq(publishedPort.id, row!.id));
		expect(after).toMatchObject({ publishedAt: null, unpublishedReason: "process_ended" });
		// Publishing again proposes the address it had.
		expect((await ports(hannah)).ports.find((x) => x.port === 5173)!.proposals[0]).toEqual({ label: "landing-5173", domain: "apps.northport.dev", edge: false });
	});

	test("closing the project unpublishes its ports", async () => {
		await publish(hannah, 5173, { label: "landing-5173", domain: "apps.northport.dev" });
		const [row] = await t.deps.db.select().from(container).where(eq(container.id, ctrId));
		for (const hook of t.deps.containerClosing) await hook(row!);
		const live = (await t.deps.db.select().from(publishedPort).where(eq(publishedPort.containerId, ctrId))).filter((r) => r.publishedAt);
		expect(live).toEqual([]);
	});

	test("without hosting on the box's runner the list says so", async () => {
		await t.deps.db.update(runner).set({ hostingEnabled: false }).where(eq(runner.id, runnerId));
		expect((await ports(hannah)).publishing).toMatchObject({ possible: false, reason: "no_hosting_runner" });
		await t.deps.db.update(runner).set({ hostingEnabled: true, version: "0.38.0" }).where(eq(runner.id, runnerId));
		t.deps.links.version = () => "0.38.0";
		expect((await ports(hannah)).publishing).toMatchObject({ possible: false, reason: "runner_update", message: expect.stringContaining("Update the computer") });
		t.deps.links.version = () => "0.39.0";
		listening = [];
	});
});
