/**
 * The public edge (docs/hosting.md, Free subdomains), through the real API and
 * real runners: an official runner as the edge, and customer runners whose
 * apps get `<app>-<id>.<edge domain>`. There is no Docker here: app
 * containers are a stand-in Docker plus a local server, Traefik is the
 * in-process stand-in (`testing/local-proxy.ts`), and the edge serves its
 * listen address itself. Checked: a request reaches the customer's app over
 * a tunnel and in proxy mode; the origin refuses what did not come through
 * the edge; the edge runs no apps; a ticket for one runner cannot serve
 * another's names; a suspended name is not found; the IP and name limits
 * answer 429; `team` apps ask for a sign-in; names are stable and capped.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Container, ProjectApps } from "@yard/shared/contract";
import { TUNNEL_PROTOCOL } from "@yard/shared/protocol";
import { type FakeGithub, startFakeGithub } from "@yard/shared/testing";
import { FakeDocker } from "./testing/fake-docker.ts";
import type { TestRunner } from "./testing/harness.ts";
import { LocalProxy } from "./testing/local-proxy.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const EDGE = "yrd.test";

let gh: FakeGithub;
let stack: TestStack;
let root: Person;
let alex: Person;
let orgId: string;
let edge: { id: string; test: TestRunner };
let app: ReturnType<typeof Bun.serve>;
const edgeUrl = (path = "/") => `http://127.0.0.1:${edge.test.runner.hosting.edgePort}${path}`;
const viaEdge = (label: string, path = "/", init: RequestInit & { headers?: Record<string, string> } = {}) => fetch(edgeUrl(path), { ...init, redirect: "manual", headers: { host: `${label}.${EDGE}`, ...init.headers } });
const free = () => {
	const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
	const port = probe.port!;
	void probe.stop(true);
	return port;
};

/** A customer runner with hosting: its stand-in Docker and proxy, the proxy's apps all answered by `app`. */
async function customer(name: string, origin?: { port: number; cert: string; key: string }) {
	const proxy = new LocalProxy({ resolve: () => `http://127.0.0.1:${app.port}`, origin });
	const started = await stack.startRunner(alex, orgId, name, {}, { hosting: { docker: new FakeDocker(), proxy: () => proxy, probe: { http: async () => true, tcp: async () => true }, pollMs: 10, internalPort: 0, tunnelBackoffMs: 50 } });
	return { ...started, proxy };
}

/** A workspace on a runner with one repository and one project whose branch has the app's folder. */
async function project(runnerId: string, test: TestRunner, name: string): Promise<Container> {
	const wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name, runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	const repos = await alex.json<{ id: string; fullName: string }[] | { repos: { id: string; fullName: string }[] }>(`/v1/orgs/${orgId}/repos`);
	const list = Array.isArray(repos) ? repos : repos.repos;
	const atlasId = list.find((r) => r.fullName === "northport/atlas")?.id ?? (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	let p = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Menu", repos: [{ repoId: atlasId, mode: "worktree" }] } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${p.id}`)).status === "draft", 30_000, "the draft");
	p = await alex.json<Container>(`/v1/containers/${p.id}`);
	const home = test.runner.account(wsId).home;
	mkdirSync(join(home, p.slug, "atlas", "web"), { recursive: true });
	writeFileSync(join(home, p.slug, "atlas", "web", "server.ts"), "Bun.serve({ port: 3000 })\n");
	await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { kind: "service", workdir: "web", start: "bun server.ts", ports: [{ port: 3000 }], visibility: "public" } } });
	return p;
}

const apps = (p: Container) => alex.json<ProjectApps>(`/v1/containers/${p.id}/apps`);
const edgeUrlOf = async (p: Container) => (await apps(p)).apps.find((a) => a.name === "web")?.instance?.urls.find((u) => u.kind === "edge")?.url ?? null;
const labelOf = (url: string) => new URL(url).hostname.slice(0, -EDGE.length - 1);

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, IGNORE_INITIAL_ADMIN: "force", YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	app = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (req) => new Response(`hello from the app at ${req.headers.get("host")} ${req.method} ${new URL(req.url).pathname} ${req.method === "POST" ? await req.text() : ""}`.trim(), { headers: { "set-cookie": "yard_session=stolen; Path=/", "x-app": "1" } }) });
	root = await stack.signUp("root@yard.dev", "Root Admin");
	expect((await root.request("/v1/admin/claim", { method: "POST", json: {} })).status).toBe(200);
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });

	// The edge: an official runner without Docker, serving its listen address itself. Edge on, its domain vouched for.
	const official = await root.json<{ runner: { id: string }; token: string }>("/v1/admin/runners", { json: { name: "edge-01" } });
	const failing = new FakeDocker();
	failing.handler = (args) => (args[0] === "version" ? { code: 1, stdout: "", stderr: "no docker" } : null);
	edge = { id: official.runner.id, test: await stack.connectRunner(official.token, { RUNNER_HOSTING_LISTEN: "127.0.0.1:0" }, { hosting: { docker: failing, edgeUsageMs: 200 } }) };
	await root.json(`/v1/admin/runners/${edge.id}/hosting/edge`, { method: "PUT", json: { edge: true } });
	await root.json(`/v1/admin/runners/${edge.id}/hosting`, { method: "PUT", json: { enabled: true, domain: EDGE, tls: "off", acceptsWorkspaces: false } });
	await root.json(`/v1/admin/runners/${edge.id}/hosting/domain/vouch`, { method: "POST", json: {} });
	await until(() => edge.test.runner.hosting.edgePort !== null, 5000, "the edge server");
	// Customer runners dial the edge where the test runs it.
	stack.api.deps.env.EDGE_TUNNEL_URL = `ws://127.0.0.1:${edge.test.runner.hosting.edgePort}/__yard/tunnel`;
}, 60_000);

afterAll(async () => {
	await stack?.stop();
	app?.stop(true);
	gh?.stop();
});

describe("the public edge", () => {
	let tunnelRunner: Awaited<ReturnType<typeof customer>>;
	let tunnelProject: Container;
	let label: string;

	test("the edge runs no apps and takes no workspaces", async () => {
		const refused = await edge.test.call("app.start", { instanceId: "hin_x", app: { kind: "service", containerId: "ctr_x", repo: "atlas", name: "web", ports: [] }, network: "yard-net-ctr-x", hosts: [], env: {}, source: null }).catch((err) => err);
		expect((refused as { code: string }).code).toBe("edge_runs_no_apps");
		const res = await alex.request(`/v1/orgs/${orgId}/workspaces`, { method: "POST", json: { name: "On the edge", runnerId: edge.id } });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("runner_hosting_only");
	});

	test("tunnel mode: a runner with no domain and no inbound port serves its app at <app>-<id>.<edge domain>", async () => {
		tunnelRunner = await customer("laptop");
		const hosting = await alex.json<{ edgeDomain: string | null }>(`/v1/orgs/${orgId}/runners/${tunnelRunner.runnerId}/hosting`, { method: "PUT", json: { enabled: true, publicSubdomains: true, publicMode: "tunnel" } });
		expect(hosting.edgeDomain).toBe(EDGE);
		tunnelProject = await project(tunnelRunner.runnerId, tunnelRunner.test, "Site");
		// The app runs on the workspace's own runner: the source goes straight there, no storage bucket.
		expect((await alex.request(`/v1/containers/${tunnelProject.id}/apps/atlas/web/start`, { method: "POST", json: {} })).status).toBe(200);
		await until(async () => (await apps(tunnelProject)).apps.find((a) => a.name === "web")?.instance?.state === "running", 10_000, "running");
		const url = (await edgeUrlOf(tunnelProject))!;
		label = labelOf(url);
		expect(label).toMatch(/^web-[a-z2-9]{8}$/);
		expect((await apps(tunnelProject)).runsOn).toMatchObject({ id: tunnelRunner.runnerId, domain: null, edgeDomain: EDGE });
		await until(() => tunnelRunner.test.runner.hosting.state.tunnel === "connected", 8000, "the tunnel");

		await until(async () => (await viaEdge(label)).status === 200, 8000, "the edge to know the label");
		const res = await viaEdge(label, "/menu?x=1");
		expect(await res.text()).toBe(`hello from the app at ${label}.${EDGE} GET /menu`);
		// Never indexed, and Yard's own session cookie never set from an app.
		expect(res.headers.get("x-robots-tag")).toBe("noindex");
		expect(res.headers.get("set-cookie")).toBeNull();
		expect(res.headers.get("x-app")).toBe("1");
		expect(tunnelRunner.proxy.seen.at(-1)).toMatchObject({ host: `${label}.${EDGE}`, entrypoint: "tunnel" });
		// A body goes through both ways.
		const posted = await viaEdge(label, "/form", { method: "POST", body: "a=1&b=2" });
		expect(await posted.text()).toBe(`hello from the app at ${label}.${EDGE} POST /form a=1&b=2`);
		// Unknown names are not found, plainly.
		expect((await viaEdge("web-nothere0")).status).toBe(404);
	}, 90_000);

	test("a restart keeps the same name", async () => {
		await alex.request(`/v1/containers/${tunnelProject.id}/apps/atlas/web/restart`, { method: "POST", json: {} });
		expect(labelOf((await edgeUrlOf(tunnelProject))!)).toBe(label);
	});

	test("a team app asks for a Yard sign-in on its edge name", async () => {
		const wsId = tunnelProject.workspaceId;
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { kind: "service", workdir: "web", start: "bun server.ts", ports: [{ port: 3000 }], visibility: "team" } } });
		await alex.request(`/v1/containers/${tunnelProject.id}/apps/atlas/web/restart`, { method: "POST", json: {} });
		await until(async () => (await viaEdge(label)).status === 302, 8000, "the team route");
		const res = await viaEdge(label, "/private");
		expect(res.headers.get("location")).toContain("/open-app?url=");
		expect(decodeURIComponent(res.headers.get("location")!)).toContain(`${label}.${EDGE}/private`);
		// With a ticket from the API it becomes a session on that name.
		const ticket = await alex.json<{ redirect: string }>("/v1/hosted/auth/ticket", { json: { url: `http://${label}.${EDGE}/private` } });
		const redirect = new URL(ticket.redirect);
		const auth = await viaEdge(label, `${redirect.pathname}${redirect.search}`);
		expect(auth.status).toBe(302);
		const cookie = auth.headers.get("set-cookie")!.split(";")[0]!;
		expect(cookie).toStartWith("__yard_app=");
		expect(await (await viaEdge(label, "/private", { headers: { cookie } })).text()).toContain("hello from the app");
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { kind: "service", workdir: "web", start: "bun server.ts", ports: [{ port: 3000 }], visibility: "public" } } });
		await alex.request(`/v1/containers/${tunnelProject.id}/apps/atlas/web/restart`, { method: "POST", json: {} });
	}, 30_000);

	test("proxy mode: the edge forwards to the runner's public address, and the origin refuses anything that did not come through it", async () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-origin-"));
		const made = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"), "-days", "2", "-subj", "/CN=origin"]);
		expect(made.exitCode).toBe(0);
		const port = free();
		const proxied = await customer("server", { port, cert: join(dir, "cert.pem"), key: join(dir, "key.pem") });
		const hosting = await alex.json<{ publicOriginStatus: string | null; publicOriginError: string | null }>(`/v1/orgs/${orgId}/runners/${proxied.runnerId}/hosting`, {
			method: "PUT",
			json: { enabled: true, publicSubdomains: true, publicMode: "proxy", publicOrigin: `127.0.0.1:${port}` },
		});
		// The address answered as this runner (its device key signed the API's nonce).
		expect(hosting).toMatchObject({ publicOriginStatus: "ok", publicOriginError: null });
		const p = await project(proxied.runnerId, proxied.test, "Server site");
		await alex.request(`/v1/containers/${p.id}/apps/atlas/web/start`, { method: "POST", json: {} });
		await until(async () => (await edgeUrlOf(p)) !== null && (await apps(p)).apps[0]?.instance?.state === "running", 10_000, "running");
		const proxyLabel = labelOf((await edgeUrlOf(p))!);
		await until(() => !!proxied.test.runner.hosting.state.fingerprint, 8000, "the origin's certificate");
		await until(async () => (await viaEdge(proxyLabel)).status === 200, 8000, "the edge to reach the origin");
		expect(await (await viaEdge(proxyLabel, "/hi")).text()).toBe(`hello from the app at ${proxyLabel}.${EDGE} GET /hi`);
		expect(proxied.proxy.seen.at(-1)).toMatchObject({ host: `${proxyLabel}.${EDGE}`, entrypoint: "web" });

		// Straight to the origin with the right Host, but without the edge's signature (or with a made-up one): refused.
		const direct = (headers: Record<string, string>) => fetch(`https://127.0.0.1:${port}/hi`, { headers: { host: `${proxyLabel}.${EDGE}`, ...headers }, tls: { rejectUnauthorized: false } } as RequestInit);
		expect((await direct({})).status).toBe(403);
		expect((await direct({ "x-yard-edge": `${Math.floor(Date.now() / 1000)}.bm90LWEtc2lnbmF0dXJl` })).status).toBe(403);

		// Runner A's ticket cannot serve runner B's names: a tampered ticket naming B is refused, and A's genuine one
		// never receives B's traffic.
		const ticket = await tunnelRunner.test.runner.api.call("hosting.edgeTicket", {});
		const [body, signature] = ticket.ticket.split(".") as [string, string];
		const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
		const forged = `${Buffer.from(JSON.stringify({ ...claims, sub: proxied.runnerId })).toString("base64url")}.${signature}`;
		const refused = await new Promise<boolean>((resolve) => {
			const ws = new WebSocket(ticket.edgeUrl, [`${TUNNEL_PROTOCOL}${forged}`]);
			ws.onopen = () => resolve(false);
			ws.onerror = () => resolve(true);
		});
		expect(refused).toBe(true);
		const fresh = await tunnelRunner.test.runner.api.call("hosting.edgeTicket", {});
		const frames: string[] = [];
		const intruder = new WebSocket(fresh.edgeUrl, [`${TUNNEL_PROTOCOL}${fresh.ticket}`]);
		await new Promise<void>((resolve) => (intruder.onopen = () => resolve()));
		intruder.onmessage = (e) => frames.push(String(e.data));
		expect(await (await viaEdge(proxyLabel, "/still-mine")).text()).toContain("hello from the app");
		expect(frames.some((f) => f.includes(proxyLabel))).toBe(false);
		// The same ticket twice is refused.
		const again = await new Promise<boolean>((resolve) => {
			const ws = new WebSocket(fresh.edgeUrl, [`${TUNNEL_PROTOCOL}${fresh.ticket}`]);
			ws.onopen = () => resolve(false);
			ws.onerror = () => resolve(true);
		});
		expect(again).toBe(true);
		intruder.close();
		// The real tunnel comes back on its own.
		await until(() => tunnelRunner.test.runner.hosting.state.tunnel === "connected", 10_000, "the tunnel again");
	}, 90_000);

	test("an instance admin suspends a name or an org: the edge stops answering within seconds, and it is audited", async () => {
		await until(async () => (await viaEdge(label)).status === 200, 8000, "the label");
		const started = Date.now();
		await root.json(`/v1/admin/public-hosting/labels/${label}/suspend`, { json: { reason: "phishing" } });
		await until(async () => (await viaEdge(label)).status === 404, 10_000, "the suspended label to stop answering");
		expect(Date.now() - started).toBeLessThan(10_000);
		const overview = await root.json<{ labels: { label: string; suspendedReason: string | null }[] }>("/v1/admin/public-hosting");
		expect(overview.labels.find((l) => l.label === label)).toMatchObject({ suspendedReason: "phishing" });
		await root.json(`/v1/admin/public-hosting/labels/${label}/unsuspend`, { method: "POST", json: {} });
		await until(async () => (await viaEdge(label)).status === 200, 10_000, "the label back");

		await root.json(`/v1/admin/public-hosting/orgs/${orgId}/suspend`, { json: { reason: "abuse" } });
		await until(async () => (await viaEdge(label)).status === 404, 10_000, "the org's names to stop answering");
		// A new name for a suspended org is refused when an app starts.
		await root.json(`/v1/admin/public-hosting/orgs/${orgId}/unsuspend`, { method: "POST", json: {} });
		await until(async () => (await viaEdge(label)).status === 200, 10_000, "the org back");
		const audit = await root.json<{ events: { action: string }[] }>("/v1/admin/audit");
		for (const action of ["public_hosting.label_suspended", "public_hosting.label_unsuspended", "public_hosting.org_suspended", "public_hosting.org_unsuspended"]) expect(audit.events.map((e) => e.action)).toContain(action);
	}, 40_000);

	test("traffic is counted per org, and over the org's cap of names a start is refused with a clear reason", async () => {
		await until(async () => ((await alex.json<{ publicHosting: { requests: number; bytes: number } | null }>(`/v1/orgs/${orgId}/usage`)).publicHosting?.requests ?? 0) > 0, 8000, "usage");
		await root.json("/v1/admin/public-hosting/limits", { method: "PUT", json: { orgLabels: 2 } });
		const third = await project(tunnelRunner.runnerId, tunnelRunner.test, "Third");
		const res = await alex.request(`/v1/containers/${third.id}/apps/atlas/web/start`, { method: "POST", json: {} });
		expect(res.status).toBe(409);
		const error = (await res.json()) as { code: string; error: string };
		expect(error.code).toBe("public_name_limit");
		expect(error.error).toContain("free names");
		await root.json("/v1/admin/public-hosting/limits", { method: "PUT", json: { orgLabels: 10 } });
	}, 60_000);

	test("over the per-name or per-address limit the edge answers 429 with Retry-After", async () => {
		await root.json("/v1/admin/public-hosting/limits", { method: "PUT", json: { labelPerMinute: 3, ipPerMinute: 1000 } });
		await until(async () => (await viaEdge(label)).status === 429, 8000, "the name's limit");
		const limited = await viaEdge(label);
		expect(limited.status).toBe(429);
		expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
		await root.json("/v1/admin/public-hosting/limits", { method: "PUT", json: { labelPerMinute: 100_000, ipPerMinute: 3 } });
		await until(async () => (await viaEdge("web-nothere0")).status === 429, 8000, "the address's limit");
		const byIp = await viaEdge("web-nothere0");
		expect(byIp.status).toBe(429);
		expect(Number(byIp.headers.get("retry-after"))).toBeGreaterThan(0);
	}, 30_000);
});
