import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { TunnelFrame } from "@yard/shared/protocol";
import type { BoxSpec } from "./box/driver.ts";
import type { StreamContext } from "./rpc.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { until } from "./testing/stack.ts";

const WS = "ws_preview0000000000000000000";
let t: TestRunner;
let spec: BoxSpec;
let server: Bun.Subprocess<"ignore", "pipe", "inherit">;
let port: number;

/** A dev server "in the box": on the process driver that is a host process carrying the box's tag, on 127.0.0.1 only. */
const SERVER = `
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(req, srv) {
		const url = new URL(req.url);
		if (url.pathname === "/hmr" && srv.upgrade(req, { headers: { "sec-websocket-protocol": "vite-hmr" } })) return;
		if (url.pathname === "/echo") return req.text().then((body) => new Response(JSON.stringify({ body, host: req.headers.get("host"), origin: req.headers.get("origin"), forwardedHost: req.headers.get("x-forwarded-host"), cookie: req.headers.get("cookie") })));
		if (url.pathname === "/away") return new Response(null, { status: 302, headers: { location: "http://localhost:" + server.port + "/landed" } });
		return new Response("<h1>Asset library</h1>", { headers: { "content-type": "text/html" } });
	},
	websocket: { message(ws, message) { ws.send("echo:" + message); } },
});
console.log(server.port);
`;

/** A `preview.open` stream as the API holds it: frames in, frames out. */
async function exchange(open: Extract<TunnelFrame, { type: "open" }>, body?: string) {
	const out: TunnelFrame[] = [];
	const data: ((chunk: unknown) => void)[] = [];
	const end: ((info: { dropped: boolean }) => void)[] = [];
	let ended = false;
	const stream: StreamContext = {
		sid: "s1",
		write: (chunk) => out.push(chunk as TunnelFrame),
		end: () => (ended = true),
		onData: (listener) => data.push(listener),
		onEnd: (listener) => end.push(listener),
	};
	await t.runner.registry.openStream("preview.open", { workspaceId: WS, port: open.path === "/nothing" ? 1 : port }, stream);
	const send = (frame: TunnelFrame) => {
		for (const listener of data) listener(frame);
	};
	send(open);
	if (!open.websocket) {
		if (body) send({ type: "data", stream: 1, data: Buffer.from(body).toString("base64") });
		send({ type: "end", stream: 1 });
	}
	return {
		out,
		send,
		get ended() {
			return ended;
		},
		close: () => {
			for (const listener of end) listener({ dropped: false });
		},
		body: () =>
			out
				.filter((f): f is Extract<TunnelFrame, { type: "data" }> => f.type === "data")
				.map((f) => Buffer.from(f.data, "base64").toString("utf8"))
				.join(""),
		response: () => out.find((f): f is Extract<TunnelFrame, { type: "response" }> => f.type === "response"),
	};
}

const open = (path: string, extra: Partial<Extract<TunnelFrame, { type: "open" }>> = {}): Extract<TunnelFrame, { type: "open" }> => ({
	type: "open",
	stream: 1,
	host: "5173-bulk-select.preview.example.net",
	method: "GET",
	path,
	headers: [["x-forwarded-proto", "https"]],
	remoteAddr: "203.0.113.9",
	...extra,
});
/** An HTTP exchange, once the runner has ended it. */
async function answered(frame: Extract<TunnelFrame, { type: "open" }>, body?: string) {
	const x = await exchange(frame, body);
	await until(() => x.ended, 15_000);
	return x;
}

beforeAll(async () => {
	t = createTestRunner();
	await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" });
	const account = t.runner.accounts.lookup(WS)!;
	spec = await t.runner.boxes.ensure(t.runner.boxes.spec(account, null));
	server = Bun.spawn(["bun", "-e", SERVER], { env: { ...process.env, YARD_BOX: spec.id }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
	const reader = server.stdout.getReader();
	const { value } = await reader.read();
	port = Number(new TextDecoder().decode(value).trim());
	reader.releaseLock();
});

afterAll(async () => {
	server?.kill();
	await t.stop();
});

describe("private previews on the runner", () => {
	test("the box's listening ports are listed with the process that holds each", async () => {
		const { running, ports } = await t.call("preview.ports", { workspaceId: WS });
		expect(running).toBe(true);
		const found = ports.find((p) => p.port === port);
		expect(found).toMatchObject({ address: "127.0.0.1", pid: server.pid });
		expect(found!.command).toContain("bun -e");
		// Only processes of this box count: the runner's own sockets on this host are not listed.
		expect(ports.every((p) => p.pid !== process.pid)).toBe(true);
	});

	test("a request reaches a server bound to 127.0.0.1 in the box, which sees itself browsed at localhost", async () => {
		const page = await answered(open("/"));
		expect(page.response()).toMatchObject({ status: 200 });
		expect(page.body()).toBe("<h1>Asset library</h1>");

		const echo = await answered(open("/echo", { method: "POST", headers: [["x-forwarded-proto", "https"], ["origin", "https://5173-bulk-select.preview.example.net"], ["content-type", "text/plain"]] }), "hello");
		expect(JSON.parse(echo.body())).toEqual({ body: "hello", host: `localhost:${port}`, origin: `http://localhost:${port}`, forwardedHost: "5173-bulk-select.preview.example.net", cookie: null });
	});

	test("a redirect to localhost goes back to the preview's own host", async () => {
		const away = await answered(open("/away"));
		const location = away.response()!.headers.find(([n]) => n.toLowerCase() === "location")?.[1];
		expect(location).toBe("https://5173-bulk-select.preview.example.net/landed");
	});

	test("a WebSocket opens with its subprotocol and carries messages both ways", async () => {
		const socket = await exchange(open("/hmr", { websocket: true, headers: [["x-forwarded-proto", "https"], ["sec-websocket-protocol", "vite-hmr"]] }));
		await until(() => socket.out.some((f) => f.type === "ws.open"), 15_000);
		expect(socket.out.find((f) => f.type === "ws.open")).toMatchObject({ protocol: "vite-hmr" });
		socket.send({ type: "ws.frame", stream: 1, binary: false, data: Buffer.from("ping").toString("base64") });
		await until(() => socket.out.some((f) => f.type === "ws.frame"), 15_000);
		const frame = socket.out.find((f): f is Extract<TunnelFrame, { type: "ws.frame" }> => f.type === "ws.frame")!;
		expect(Buffer.from(frame.data, "base64").toString("utf8")).toBe("echo:ping");
		socket.send({ type: "ws.close", stream: 1, code: 1000 });
		await until(() => socket.ended, 15_000);
	});

	test("a port nothing listens on answers 502 with a reason", async () => {
		const none = await answered(open("/nothing"));
		expect(none.response()).toMatchObject({ status: 502 });
		expect(none.body()).toContain("Nothing answers on port 1");
	});

	test("a stopped box answers without being started", async () => {
		await t.runner.boxes.stop(spec.id);
		await until(async () => !(await t.runner.driver.running(spec.id)), 15_000);
		expect(await t.call("preview.ports", { workspaceId: WS })).toEqual({ running: false, ports: [] });
		const stopped = await answered(open("/"));
		expect(stopped.response()).toMatchObject({ status: 502 });
		expect(await t.runner.driver.running(spec.id)).toBe(false);
	});
});
