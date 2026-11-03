/**
 * A port of a project's box published with a free name on the public edge (docs/previews.md, Publishing a port),
 * through the real API and real runners: an official runner as the edge, and a customer runner (tunnel mode, then
 * proxy mode) that holds the box. As in `hosting-edge.test.ts` there is no Docker: Traefik is the in-process stand-in
 * (`testing/local-proxy.ts`), which routes a published port to the runner's own hosting server, and that server relays
 * into the box (the process driver runs the relay on the host). Checked: the dialog's options offer the edge domain; a
 * Public port answers at `<label>.<edge domain>` through the tunnel, without Yard's cookies reaching the server; a Team
 * port asks for a Yard sign-in there and opens with a ticket; unpublished, the edge answers its neutral 404; in proxy
 * mode the edge reaches the runner's public address, and the origin refuses what did not come through the edge.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Container, PreviewPorts, PublishedPort } from "@yard/shared/contract";
import { FakeDocker } from "./testing/fake-docker.ts";
import type { TestRunner } from "./testing/harness.ts";
import { LocalProxy } from "./testing/local-proxy.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const EDGE = "yrd.test";

const SERVER = `
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		return new Response("served from the box: " + req.headers.get("host") + " " + url.pathname + " cookie=" + (req.headers.get("cookie") ?? "") + " ticket=" + (req.headers.get("x-yard-ticket") ?? ""), { headers: { "set-cookie": "yard_session=planted; Path=/" } });
	},
});
console.log(server.port);
`;

let stack: TestStack;
let root: Person;
let alex: Person;
let orgId: string;
let edge: { id: string; test: TestRunner };
const servers: Bun.Subprocess<"ignore", "pipe", "inherit">[] = [];
const edgeUrl = (path = "/") => `http://127.0.0.1:${edge.test.runner.hosting.edgePort}${path}`;
const viaEdge = (label: string, path = "/", headers: Record<string, string> = {}) => fetch(edgeUrl(path), { redirect: "manual", headers: { host: `${label}.${EDGE}`, ...headers } });
const free = () => {
	const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
	const port = probe.port!;
	void probe.stop(true);
	return port;
};

/** A customer runner with hosting; its stand-in proxy sends published ports to the runner's own server, as Traefik does. */
async function customer(name: string, origin?: { port: number; cert: string; key: string }) {
	const proxy = new LocalProxy({ resolve: (url) => url, origin });
	const started = await stack.startRunner(alex, orgId, name, {}, { hosting: { docker: new FakeDocker(), proxy: () => proxy, probe: { http: async () => true, tcp: async () => true }, pollMs: 10, internalPort: 0, tunnelBackoffMs: 50 } });
	return { ...started, proxy };
}

/** A project on the runner, with a server listening in its box: answers the project and the port. */
async function projectWithServer(runner: { runnerId: string; test: TestRunner }, name: string): Promise<{ project: Container; port: number }> {
	const ws = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name, runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${ws}`)).status === "ready", 10_000, "workspace");
	const project = await alex.json<Container>(`/v1/workspaces/${ws}/containers`, { json: { instructions: name } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 30_000, "the draft");
	const r = runner.test.runner;
	const spec = await r.boxes.ensure(r.boxes.spec(r.account(ws), project.slug));
	const server = Bun.spawn(["bun", "-e", SERVER], { env: { ...process.env, YARD_BOX: spec.id }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
	servers.push(server);
	const reader = server.stdout.getReader();
	const port = Number(new TextDecoder().decode((await reader.read()).value).trim());
	reader.releaseLock();
	await until(async () => (await alex.json<PreviewPorts>(`/v1/containers/${project.id}/previews`)).ports.some((p) => p.port === port), 10_000, "the port listed");
	return { project: await alex.json<Container>(`/v1/containers/${project.id}`), port };
}

const portsOf = (p: Container) => alex.json<PreviewPorts>(`/v1/containers/${p.id}/previews`);
const publish = (p: Container, port: number, json: Record<string, unknown>) => alex.request(`/v1/containers/${p.id}/previews/${port}/publish`, { method: "PUT", json: { until: "manual", ...json } });

beforeAll(async () => {
	stack = await bootStack({ IGNORE_INITIAL_ADMIN: "force", YARD_ENABLE_FAKE_AGENT: "1" });
	root = await stack.signUp("root@yard.dev", "Root Admin");
	expect((await root.request("/v1/admin/claim", { method: "POST", json: {} })).status).toBe(200);
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;

	// The edge: an official runner without Docker, serving its listen address itself, its domain vouched for.
	const official = await root.json<{ runner: { id: string }; token: string }>("/v1/admin/runners", { json: { name: "edge-01" } });
	const failing = new FakeDocker();
	failing.handler = (args) => (args[0] === "version" ? { code: 1, stdout: "", stderr: "no docker" } : null);
	edge = { id: official.runner.id, test: await stack.connectRunner(official.token, { RUNNER_HOSTING_LISTEN: "127.0.0.1:0" }, { hosting: { docker: failing, edgeUsageMs: 200 } }) };
	await root.json(`/v1/admin/runners/${edge.id}/hosting/edge`, { method: "PUT", json: { edge: true } });
	await root.json(`/v1/admin/runners/${edge.id}/hosting`, { method: "PUT", json: { enabled: true, domain: EDGE, tls: "off", acceptsWorkspaces: false } });
	await root.json(`/v1/admin/runners/${edge.id}/hosting/domain/vouch`, { method: "POST", json: {} });
	await until(() => edge.test.runner.hosting.edgePort !== null, 5000, "the edge server");
	stack.api.deps.env.EDGE_TUNNEL_URL = `ws://127.0.0.1:${edge.test.runner.hosting.edgePort}/__yard/tunnel`;
}, 60_000);

afterAll(async () => {
	for (const s of servers) s.kill();
	await stack?.stop();
});

describe("a published port with a free name on the edge", () => {
	test("tunnel mode: Public opens through the edge, Team asks for a sign-in, and unpublished the edge answers 404", async () => {
		const laptop = await customer("laptop");
		await alex.json(`/v1/orgs/${orgId}/runners/${laptop.runnerId}/hosting`, { method: "PUT", json: { enabled: true, publicSubdomains: true, publicMode: "tunnel" } });
		await until(() => laptop.test.runner.hosting.state.tunnel === "connected", 8000, "the tunnel");
		const { project, port } = await projectWithServer(laptop, "Landing");

		// The dialog's options: this runner, no domain of its own, the edge's; the proposal is a free name.
		const listed = await portsOf(project);
		expect(listed.publishing).toMatchObject({ possible: true, runner: { id: laptop.runnerId, domains: [], edgeDomain: EDGE } });
		const proposal = listed.ports.find((p) => p.port === port)!.proposals[0]!;
		expect(proposal).toMatchObject({ domain: EDGE, edge: true });
		expect(proposal.label).toMatch(new RegExp(`^${project.slug.slice(0, 40)}-${port}-[a-z2-9]{8}$`));

		// Public: anyone with the address, through the edge and the tunnel into the box.
		const res = await publish(project, port, { label: proposal.label, domain: EDGE, visibility: "public" });
		expect(res.status).toBe(200);
		const published = (await res.json()) as PublishedPort;
		expect(published).toMatchObject({ host: `${proposal.label}.${EDGE}`, edge: true, visibility: "public" });
		await until(async () => (await viaEdge(proposal.label, "/menu")).status === 200, 10_000, "the edge to serve the port");
		const page = await viaEdge(proposal.label, "/menu", { cookie: "yard_session=mine; theme=dark", "x-yard-ticket": "secret" });
		expect(await page.text()).toBe(`served from the box: localhost:${port} /menu cookie=theme=dark ticket=`);
		expect(page.headers.get("set-cookie")).toBeNull();
		expect(laptop.proxy.seen.at(-1)).toMatchObject({ host: `${proposal.label}.${EDGE}`, entrypoint: "tunnel" });

		// Team: a signed-out visitor is sent to Yard's sign-in; with a ticket from the API it becomes a session there.
		expect((await publish(project, port, { label: proposal.label, domain: EDGE, visibility: "team" })).status).toBe(200);
		await until(async () => (await viaEdge(proposal.label, "/private")).status === 302, 8000, "the team route");
		const refused = await viaEdge(proposal.label, "/private");
		expect(decodeURIComponent(refused.headers.get("location")!)).toContain(`/open-app?url=`);
		const ticket = await alex.json<{ redirect: string }>("/v1/hosted/auth/ticket", { json: { url: `http://${proposal.label}.${EDGE}/private` } });
		const redirect = new URL(ticket.redirect);
		const auth = await viaEdge(proposal.label, `${redirect.pathname}${redirect.search}`);
		expect(auth.status).toBe(302);
		const cookie = auth.headers.get("set-cookie")!.split(";")[0]!;
		const inside = await viaEdge(proposal.label, "/private", { cookie });
		expect(await inside.text()).toBe(`served from the box: localhost:${port} /private cookie= ticket=`);

		// Unpublished: the edge no longer knows the name.
		expect((await alex.request(`/v1/containers/${project.id}/previews/${port}/publish`, { method: "DELETE" })).status).toBe(204);
		await until(async () => (await viaEdge(proposal.label)).status === 404, 10_000, "the edge's neutral 404");
		expect((await portsOf(project)).ports.find((p) => p.port === port)!.published).toBeNull();

		// From the box: `yard preview publish` takes the address the dialog proposes, for the team; unpublish takes it away.
		const r = laptop.test.runner;
		const spec = r.boxes.spec(r.account(project.workspaceId), project.slug);
		const release = r.boxCli.hold(spec);
		mkdirSync(join(spec.runDir, "cli"), { recursive: true });
		// A terminal's session holds only while the terminal it names is open.
		stack.api.deps.terminals.add({ id: "trm_test", workspaceId: project.workspaceId, container: project.slug, runnerId: "", title: "test", userId: alex.id, shared: false });
		const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: project.workspaceId, container: project.slug, kind: "terminal", ref: "trm_test", ttlMs: 60_000 });
		const ask = async (name: string, request: Record<string, unknown>) => {
			writeFileSync(join(spec.runDir, "cli", `${name}.json`), JSON.stringify({ session, request }));
			const result = join(spec.runDir, "cli", `${name}.result.json`);
			await until(() => existsSync(result), 30_000, "the answer");
			return JSON.parse(readFileSync(result, "utf8"));
		};
		expect(await ask("p1", { op: "previews.publish", port })).toMatchObject({ ok: true, data: { published: { host: `${proposal.label}.${EDGE}`, visibility: "team", until: "process" } } });
		expect((await portsOf(project)).ports.find((p) => p.port === port)!.published).toMatchObject({ visibility: "team" });
		expect(await ask("p2", { op: "previews.unpublish", port })).toMatchObject({ ok: true });
		expect((await portsOf(project)).ports.find((p) => p.port === port)!.published).toBeNull();
		release();
	}, 120_000);

	test("proxy mode: the edge reaches the runner's public address, and the origin refuses a request without the edge's signature", async () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-origin-"));
		const made = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"), "-days", "2", "-subj", "/CN=origin"]);
		expect(made.exitCode).toBe(0);
		const originPort = free();
		const server = await customer("server", { port: originPort, cert: join(dir, "cert.pem"), key: join(dir, "key.pem") });
		const hosting = await alex.json<{ publicOriginStatus: string | null }>(`/v1/orgs/${orgId}/runners/${server.runnerId}/hosting`, { method: "PUT", json: { enabled: true, publicSubdomains: true, publicMode: "proxy", publicOrigin: `127.0.0.1:${originPort}` } });
		expect(hosting.publicOriginStatus).toBe("ok");
		await until(() => !!server.test.runner.hosting.state.fingerprint, 8000, "the origin's certificate");
		const { project, port } = await projectWithServer(server, "Storybook");
		const proposal = (await portsOf(project)).ports.find((p) => p.port === port)!.proposals.find((p) => p.edge)!;
		expect((await publish(project, port, { label: proposal.label, domain: EDGE, visibility: "public" })).status).toBe(200);
		await until(async () => (await viaEdge(proposal.label, "/hi")).status === 200, 10_000, "the edge to reach the origin");
		expect(await (await viaEdge(proposal.label, "/hi")).text()).toBe(`served from the box: localhost:${port} /hi cookie= ticket=`);
		expect(server.proxy.seen.at(-1)).toMatchObject({ host: `${proposal.label}.${EDGE}`, entrypoint: "web" });
		// Straight to the origin with the right Host but no signature: refused.
		const direct = await fetch(`https://127.0.0.1:${originPort}/hi`, { headers: { host: `${proposal.label}.${EDGE}` }, tls: { rejectUnauthorized: false } } as RequestInit);
		expect(direct.status).toBe(403);
		expect((await alex.request(`/v1/containers/${project.id}/previews/${port}/publish`, { method: "DELETE" })).status).toBe(204);
		await until(async () => (await viaEdge(proposal.label, "/hi")).status === 404, 10_000, "the edge's neutral 404");
	}, 120_000);
});
