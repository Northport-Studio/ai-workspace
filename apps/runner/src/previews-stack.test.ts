import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Container, PreviewPorts } from "@yard/shared/contract";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

/**
 * Private previews end to end (docs/previews.md): a server in a project's box, opened at its preview host on the API
 * with a ticket and a host-only cookie, over the runner's link, WebSockets included.
 */
let stack: TestStack;
let alex: Person;
let mallory: Person;
let ws: string;
let runner: { runnerId: string; test: TestRunner };
let project: Container;
let server: Bun.Subprocess<"ignore", "pipe", "inherit">;
let port: number;
let host: string;

const SERVER = `
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(req, srv) {
		const url = new URL(req.url);
		if (url.pathname === "/hmr" && srv.upgrade(req, { headers: { "sec-websocket-protocol": "vite-hmr" } })) return;
		if (url.pathname === "/echo") return new Response(JSON.stringify({ cookie: req.headers.get("cookie"), ticket: req.headers.get("x-yard-ticket"), host: req.headers.get("host") }), { headers: [["set-cookie", "yard_session=planted; Path=/"], ["set-cookie", "theme=dark; Path=/"]] });
		return new Response("<h1>Asset library</h1>", { headers: { "content-type": "text/html" } });
	},
	websocket: {
		open(ws) { ws.send(JSON.stringify({ type: "connected" })); },
		message(ws, message) { ws.send("echo:" + message); },
	},
});
console.log(server.port);
`;

/** A request to the preview host: the API answers on localhost, the host header says which preview. */
const visit = (path: string, headers: Record<string, string> = {}, hostName = host) => fetch(`${stack.url}${path}`, { headers: { host: hostName, ...headers }, redirect: "manual" });
const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith("__yard_preview="))?.split(";")[0] ?? "";

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	mallory = await stack.signUp("mallory@elsewhere.dev");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	ws = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${ws}`)).status === "ready", 10_000, "workspace");
	project = await alex.json<Container>(`/v1/workspaces/${ws}/containers`, { json: { instructions: "Bulk select" } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 30_000, "the draft");
	const r = runner.test.runner;
	const spec = await r.boxes.ensure(r.boxes.spec(r.account(ws), project.slug));
	server = Bun.spawn(["bun", "-e", SERVER], { env: { ...process.env, YARD_BOX: spec.id }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
	const reader = server.stdout.getReader();
	port = Number(new TextDecoder().decode((await reader.read()).value).trim());
	reader.releaseLock();
	host = `${port}-${project.slug.slice(0, 30)}-${project.id.slice(4)}.preview.localhost:${stack.api.port}`;
}, 90_000);

afterAll(async () => {
	server?.kill();
	await stack?.stop();
});

describe("private previews of a project's box", () => {
	test("the box's ports are listed with their private address", async () => {
		const list = await alex.json<PreviewPorts>(`/v1/containers/${project.id}/previews`);
		expect(list).toMatchObject({ enabled: true, running: true });
		expect(list.ports.find((p) => p.port === port)).toMatchObject({ address: "127.0.0.1", pid: server.pid, url: `http://${host}/` });
		// Someone outside the organization sees nothing of it.
		expect((await mallory.request(`/v1/containers/${project.id}/previews`)).status).toBe(404);
	});

	test("without a sign-in a page is sent to Yard's sign-in, anything else is refused", async () => {
		const page = await visit("/", { accept: "text/html" });
		expect(page.status).toBe(302);
		expect(page.headers.get("location")).toBe(`${ORIGIN}/open-app?url=${encodeURIComponent(`http://${host}/`)}`);
		expect((await visit("/app.js")).status).toBe(401);
		// In a frame there is no sign-in to go to.
		expect((await visit("/", { accept: "text/html", "sec-fetch-dest": "iframe" })).status).toBe(401);
		// A host that is no preview of a live project is not served (and is not the API either).
		expect((await visit("/v1/health", {}, `${port}-${project.id.slice(4)}.preview.localhost`)).status).toBe(404);
	});

	test("a ticket opens the host for its person, and the cookie it leaves works on that host only", async () => {
		expect((await mallory.request(`/v1/containers/${project.id}/previews/${port}/open`, { json: {} })).status).toBe(404);
		const opened = await alex.json<{ url: string; redirect: string }>(`/v1/containers/${project.id}/previews/${port}/open`, { json: { path: "/echo" } });
		expect(opened.url).toBe(`http://${host}/echo`);
		const auth = new URL(opened.redirect);
		expect(auth.host).toBe(host);
		const signed = await visit(`${auth.pathname}${auth.search}`);
		expect(signed.status).toBe(302);
		expect(signed.headers.get("location")).toBe("/echo");
		const cookie = cookieOf(signed);
		expect(cookie).toMatch(/^__yard_preview=/);
		// Host-only: no Domain attribute, so a sibling preview never gets it.
		expect(signed.headers.getSetCookie()[0]).not.toMatch(/domain=/i);

		const echo = await visit("/echo", { cookie: `${cookie}; ${alex.cookie}; theme=light` });
		expect(echo.status).toBe(200);
		// Neither Yard's session nor the preview's own cookie reaches the server; its own cookies do.
		expect(await echo.json()).toEqual({ cookie: "theme=light", ticket: null, host: `localhost:${port}` });
		// And the server cannot set Yard's session cookie.
		expect(echo.headers.getSetCookie()).toEqual(["theme=dark; Path=/"]);

		// The same cookie on another port of the project opens nothing.
		const other = host.replace(/^\d+/, String(port === 65535 ? 65534 : port + 1));
		expect((await visit("/echo", { cookie }, other)).status).toBe(401);
		// A ticket is for one host too.
		expect((await visit(`${auth.pathname}${auth.search}`, {}, other)).status).toBe(403);
	});

	test("the web app's /open-app and a script's ticket header work as for team apps", async () => {
		const viaOpenApp = await alex.json<{ redirect: string; ticket: string }>("/v1/hosted/auth/ticket", { json: { url: `http://${host}/echo` } });
		expect(new URL(viaOpenApp.redirect).host).toBe(host);
		const scripted = await visit("/echo", { "x-yard-ticket": viaOpenApp.ticket });
		expect(scripted.status).toBe(200);
		expect(((await scripted.json()) as { ticket: string | null }).ticket).toBeNull();
		expect((await mallory.request("/v1/hosted/auth/ticket", { json: { url: `http://${host}/` } })).status).toBe(404);
	});

	test("a WebSocket opens through the preview, the server's first message included", async () => {
		const ticket = (await alex.json<{ ticket: string }>("/v1/hosted/auth/ticket", { json: { url: `http://${host}/` } })).ticket;
		const socket = new WebSocket(`${stack.url.replace("http", "ws")}/hmr`, { headers: { host, "x-yard-ticket": ticket }, protocols: ["vite-hmr"] } as never);
		const messages: string[] = [];
		socket.addEventListener("message", (event) => messages.push(String(event.data)));
		await until(() => messages.length >= 1, 15_000, "the server's greeting");
		expect(socket.protocol).toBe("vite-hmr");
		expect(JSON.parse(messages[0]!)).toEqual({ type: "connected" });
		socket.send("ping");
		await until(() => messages.includes("echo:ping"), 15_000, "the echo");
		socket.close();
	});
});
