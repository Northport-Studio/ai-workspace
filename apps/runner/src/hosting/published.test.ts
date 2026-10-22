/**
 * Published ports (docs/previews.md, Publishing a port): the route files a team, a public and an edge-named port get,
 * that they go on unpublish and with hosting off, that a restart routes them again, the relay into the box (Yard's
 * cookies and ticket never reach the server there, redirects come back to the public host, WebSockets pass), and the
 * sweep that drops a port whose process ended or whose box stopped.
 */
import { afterAll, describe, expect, test } from "bun:test";
import type { BoxPort } from "@yard/shared/contract";
import type { PublishedRoute, UnpublishReason } from "@yard/shared/protocol";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allowedHost, appRouteConfig, type HostingProxy, type Route } from "./proxy.ts";
import { type BoxPorts, PUBLISHED_PREFIX, PublishedPorts, publishedRoutes } from "./published.ts";

/** A proxy that only keeps the route files it was given. */
function recordingProxy(): HostingProxy & { files: Map<string, Route[]> } {
	const files = new Map<string, Route[]>();
	return {
		files,
		async ensureNetwork() {},
		async start() {},
		async stop() {},
		async running() {
			return true;
		},
		async join() {},
		async leave() {},
		publish: (id, routes) => void files.set(id, routes),
		unpublish: (id) => void files.delete(id),
		published: () => [...files.keys()],
		tunnelEntrypoint: () => null,
		originAddress: () => null,
	};
}

const route = (over: Partial<PublishedRoute> = {}): PublishedRoute => ({ id: "ppt_1", workspaceId: "ws_1", container: "landing", port: 5173, host: "landing-5173.apps.test", edge: false, visibility: "public", until: "manual", pid: 42, ...over });

/** The "box": a server on loopback standing in for the bridge, recording what reached it. */
const seen: { path: string; headers: Record<string, string> }[] = [];
const box = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(req, server) {
		if (server.upgrade(req)) return undefined;
		const url = new URL(req.url);
		seen.push({ path: url.pathname + url.search, headers: Object.fromEntries(req.headers) });
		if (url.pathname === "/go") return new Response(null, { status: 302, headers: { location: "http://localhost:5173/next" } });
		const headers = new Headers({ "content-type": "text/plain" });
		headers.append("set-cookie", "theirs=1; Path=/; Domain=localhost");
		headers.append("set-cookie", "__yard_app=stolen; Path=/");
		return new Response(`hello from ${req.headers.get("host")}`, { headers });
	},
	websocket: {
		message: (ws, m) => {
			ws.send(`echo ${m}`);
		},
	},
});
afterAll(() => void box.stop(true));

function setup(boxes: Partial<BoxPorts> = {}) {
	const proxy = recordingProxy();
	const emitted: { id: string; reason: UnpublishReason }[] = [];
	let holds = 0;
	const ports = new PublishedPorts({
		dataDir: mkdtempSync(join(tmpdir(), "yard-published-")),
		proxy: () => proxy,
		boxes: {
			open: async () => {
				holds += 1;
				return { address: `127.0.0.1:${box.port}`, release: () => (holds -= 1) };
			},
			listening: async () => [],
			...boxes,
		},
		emit: (id, reason) => emitted.push({ id, reason }),
		sweepMs: 60_000,
	});
	return { proxy, ports, emitted, holds: () => holds };
}

describe("routes", () => {
	test("a team port goes through forward-auth, a public one does not; both go to the runner's own server", () => {
		const s = { tls: "off" as const, domain: "apps.test", domains: [], edge: null };
		const team = appRouteConfig(publishedRoutes(route({ visibility: "team" }), { daemonUrl: "http://10.0.0.1:7480" }), s) as any;
		const open = appRouteConfig(publishedRoutes(route(), { daemonUrl: "http://10.0.0.1:7480" }), s) as any;
		const [teamRouter] = Object.values(team.http.routers) as any[];
		const [openRouter] = Object.values(open.http.routers) as any[];
		expect(teamRouter.rule).toBe("Host(`landing-5173.apps.test`)");
		expect(teamRouter.middlewares).toContain("yard-team-auth@file");
		expect(openRouter.middlewares).not.toContain("yard-team-auth@file");
		expect(openRouter.middlewares).toContain("yard-strip-headers@file");
		expect((Object.values(open.http.services)[0] as any).loadBalancer.servers[0].url).toBe("http://10.0.0.1:7480");
	});

	test("an edge name comes in through the tunnel, or with the edge's signature in proxy mode", () => {
		const r = publishedRoutes(route({ host: "landing-5173-ab12cd34.yrd.test", edge: true }), { daemonUrl: "http://10.0.0.1:7480" });
		const tunnel = Object.values((appRouteConfig(r, { tls: "off", domain: null, domains: [], edge: { domain: "yrd.test", mode: "tunnel" } }) as any).http.routers)[0] as any;
		const proxy = Object.values((appRouteConfig(r, { tls: "off", domain: null, domains: [], edge: { domain: "yrd.test", mode: "proxy" } }) as any).http.routers)[0] as any;
		expect(tunnel.entryPoints).toEqual(["tunnel"]);
		expect(proxy.middlewares[0]).toBe("yard-edge-auth@file");
	});

	test("a host outside the verified domains and the edge gets no router", () => {
		const r = publishedRoutes(route({ host: "landing-5173.elsewhere.test" }), { daemonUrl: "http://x" });
		expect(allowedHost(r[0]!, { domain: "apps.test", domains: [], edge: null })).toBe(false);
		expect(Object.keys((appRouteConfig(r, { tls: "off", domain: "apps.test", domains: [], edge: null }) as any).http.routers)).toEqual([]);
	});

	test("publish writes a route file, unpublish removes it, a restart routes what was saved, and stale files go", () => {
		const { proxy, ports } = setup();
		ports.attach({ daemonUrl: "http://10.0.0.1:7480" });
		ports.publish(route());
		expect(proxy.files.get(`${PUBLISHED_PREFIX}ppt_1`)?.[0]?.host).toBe("landing-5173.apps.test");
		proxy.files.set(`${PUBLISHED_PREFIX}ppt_gone`, []);
		// A restart: a new instance on the same data directory routes the saved ports and drops the others.
		const again = new PublishedPorts({ dataDir: (ports as any).o.dataDir, proxy: () => proxy, boxes: null, emit: () => {} });
		again.attach({ daemonUrl: "http://10.0.0.2:7480" });
		expect(proxy.files.get(`${PUBLISHED_PREFIX}ppt_1`)?.[0]?.url).toBe("http://10.0.0.2:7480");
		expect(proxy.files.has(`${PUBLISHED_PREFIX}ppt_gone`)).toBe(false);
		ports.unpublish("ppt_1");
		expect(proxy.files.has(`${PUBLISHED_PREFIX}ppt_1`)).toBe(false);
		expect(ports.byHost("landing-5173.apps.test")).toBeNull();
	});

	test("the API's list wins, and hosting off drops everything and says so", () => {
		const { proxy, ports, emitted } = setup();
		ports.attach({ daemonUrl: "http://x" });
		ports.publish(route());
		ports.replace([route({ id: "ppt_2", host: "storybook-6006.apps.test", port: 6006 })]);
		expect([...proxy.files.keys()]).toEqual([`${PUBLISHED_PREFIX}ppt_2`]);
		ports.clear("hosting_off");
		expect(proxy.files.size).toBe(0);
		expect(emitted).toEqual([{ id: "ppt_2", reason: "hosting_off" }]);
	});
});

describe("lifetime", () => {
	test("until the process stops: dropped once its pid no longer listens", async () => {
		let listening: BoxPort[] = [{ port: 5173, address: "127.0.0.1", pid: 42, ancestors: [7], command: "vite" }];
		const { ports, emitted } = setup({ listening: async () => listening });
		ports.publish(route({ until: "process" }));
		await ports.sweep();
		expect(emitted).toEqual([]);
		// Restarted under another pid: the process it was published for ended.
		listening = [{ port: 5173, address: "127.0.0.1", pid: 99, ancestors: [7], command: "vite" }];
		await ports.sweep();
		expect(emitted).toEqual([{ id: "ppt_1", reason: "process_ended" }]);
		ports.stop();
	});

	test("until the box stops: dropped when it stops; manual ones stay", () => {
		const { ports, emitted } = setup();
		ports.publish(route({ id: "ppt_box", until: "box", host: "a.apps.test" }));
		ports.publish(route({ id: "ppt_manual", until: "manual", host: "b.apps.test" }));
		ports.boxStopped("ws_1", "other");
		expect(emitted).toEqual([]);
		ports.boxStopped("ws_1", "landing");
		expect(emitted).toEqual([{ id: "ppt_box", reason: "box_stopped" }]);
		expect(ports.byHost("b.apps.test")?.id).toBe("ppt_manual");
	});
});

describe("relay", () => {
	const { ports, holds } = setup();
	ports.publish(route());
	const front = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (req, server) => ports.relay(ports.byHost(req.headers.get("host") ?? "")!, req, server as never),
		websocket: ports.websocket as never,
	});
	afterAll(() => void front.stop(true));
	const at = (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${front.port}${path}`, { ...init, headers: { host: "landing-5173.apps.test", "x-forwarded-proto": "https", ...(init.headers as Record<string, string>) }, redirect: "manual" });

	test("the server in the box is browsed at localhost and never sees Yard's cookies or ticket", async () => {
		const res = await at("/page?x=1", { headers: { cookie: "theirs=1; __yard_app=s; yard_session=t", "x-yard-ticket": "tk", origin: "https://landing-5173.apps.test" } });
		expect(await res.text()).toBe("hello from localhost:5173");
		const last = seen.at(-1)!;
		expect(last.path).toBe("/page?x=1");
		expect(last.headers.cookie).toBe("theirs=1");
		expect(last.headers["x-yard-ticket"]).toBeUndefined();
		expect(last.headers.origin).toBe("http://localhost:5173");
		expect(last.headers["x-forwarded-host"]).toBe("landing-5173.apps.test");
		// Its own cookie loses the localhost domain; one named like Yard's is dropped.
		expect(res.headers.getSetCookie()).toEqual(["theirs=1; Path=/"]);
		await Bun.sleep(20);
		expect(holds()).toBe(0);
	});

	test("a redirect to localhost comes back to the public host", async () => {
		const res = await at("/go");
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("https://landing-5173.apps.test/next");
	});

	test("WebSockets pass both ways (Vite's HMR)", async () => {
		const ws = new WebSocket(`ws://127.0.0.1:${front.port}/hmr`, { headers: { host: "landing-5173.apps.test" } } as never);
		const got = await new Promise<string>((resolve, reject) => {
			ws.addEventListener("open", () => ws.send("ping"));
			ws.addEventListener("message", (e) => resolve(String(e.data)));
			ws.addEventListener("error", () => reject(new Error("socket failed")));
		});
		expect(got).toBe("echo ping");
		ws.close();
	});

	test("a stopped box answers 502 not running", async () => {
		const stopped = setup({ open: async () => null });
		stopped.ports.publish(route());
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: ((req: Request, s: unknown) => stopped.ports.relay(route(), req, s as never)) as never });
		const res = await fetch(`http://127.0.0.1:${server.port}/`);
		expect(res.status).toBe(502);
		expect(await res.text()).toContain("Not running");
		void server.stop(true);
	});
});
