import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "./config.ts";
import { loadDevice } from "./device.ts";
import { hostExec } from "./exec.ts";
import { Link } from "./link.ts";
import { loadPersistedConfig } from "./persist.ts";
import { RpcRegistry } from "./rpc.ts";
import { createTestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let orgId: string;

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
});
afterAll(() => stack.stop());

const listRunners = async (who: Person, org = orgId) => (await who.json<{ runners: { id: string; name: string; online: boolean; kind: string; capabilities: { driver: string } | null }[] }>(`/v1/orgs/${org}/runners`)).runners;

describe("runner link", () => {
	test("a registered runner connects, reports capabilities and answers RPC", async () => {
		expect(await listRunners(alex)).toEqual([]);
		const { runnerId, test: r } = await stack.startRunner(alex, orgId, "northport-gpu-01");

		const [listed] = await listRunners(alex);
		expect(listed).toMatchObject({ id: runnerId, name: "northport-gpu-01", online: true, kind: "org" });
		expect(listed!.capabilities!.driver).toBe("process");

		const info = await stack.api.deps.links.call(runnerId, "runner.info", {});
		expect(info.cpus).toBeGreaterThan(0);

		// The runner can call the API too.
		const time = await r.runner.api.call("api.time", {});
		expect(Date.parse(time.time)).toBeGreaterThan(0);
	});

	test("RPC errors, invalid params and unknown workspaces come back as typed errors", async () => {
		const [runner] = await listRunners(alex);
		const links = stack.api.deps.links;
		expect(links.call(runner!.id, "fs.read", { root: { workspaceId: "ws_missing", scope: "workspace" }, path: "x" })).rejects.toMatchObject({ code: "workspace_not_provisioned" });
		expect(links.call(runner!.id, "fs.read", { root: { workspaceId: 5 } } as never)).rejects.toMatchObject({ code: "invalid_params" });
		expect(links.call("rnr_not_connected", "runner.info", {})).rejects.toMatchObject({ code: "runner_offline", status: 409 });
	});

	test("files and a terminal work end to end through the API's registry", async () => {
		const [runner] = await listRunners(alex);
		const links = stack.api.deps.links;
		const ws = "ws_linktest00000000000000000";
		await links.call(runner!.id, "workspace.provision", { workspaceId: ws, orgId });
		const root = { workspaceId: ws, scope: "workspace" as const };
		await links.call(runner!.id, "fs.write", { root, path: "canvas/hello.md", content: "hi", encoding: "utf8" });
		expect((await links.call(runner!.id, "fs.read", { root, path: "canvas/hello.md" })).content).toBe("hi");

		const stream = await links.openStream(runner!.id, "pty.open", { workspaceId: ws, terminalId: "trm_1", cols: 80, rows: 24 });
		let output = "";
		let ended: { code?: number } | null = null;
		stream.onData((chunk) => {
			const c = chunk as { type: string; data?: string };
			if (c.type === "output" && c.data) output += Buffer.from(c.data, "base64").toString("utf8");
		});
		stream.onEnd((info) => {
			ended = info;
		});
		stream.write({ type: "input", data: "cat canvas/hello.md; echo; echo DONE-$((40+2))\n" });
		await until(() => output.includes("DONE-42"), 8000, "terminal output");
		expect(output).toContain("hi");
		stream.write({ type: "input", data: "exit\n" });
		await until(() => ended !== null, 8000, "terminal exit");
	});

	test("a terminal's shell reaches GitHub through its environment; the next shell without a token has none", async () => {
		const [runner] = await listRunners(alex);
		const links = stack.api.deps.links;
		const ws = "ws_linktest00000000000000000";
		const token = "ghu_shellOnlyToken0123456789abcdef";
		const shell = async (terminalId: string, github?: { token: string }) => {
			const stream = await links.openStream(runner!.id, "pty.open", { workspaceId: ws, terminalId, cols: 200, rows: 24, github });
			let output = "";
			let ended = false;
			stream.onData((chunk) => {
				const c = chunk as { type: string; data?: string };
				if (c.type === "output" && c.data) output += Buffer.from(c.data, "base64").toString("utf8");
			});
			stream.onEnd(() => (ended = true));
			// askpass answers git's prompt for the GitHub host the API stamped on the token, and nothing for another host.
			stream.write({ type: "input", data: `echo "LEN-\${#GH_TOKEN}-\${#GITHUB_TOKEN} ask=$([ -n "$GIT_ASKPASS" ] && "$GIT_ASKPASS" "Password for 'https://x-access-token@${links.gitHost}': " | wc -c) other=$([ -n "$GIT_ASKPASS" ] && "$GIT_ASKPASS" "Password for 'https://evil.example': " | wc -c)"; exit\n` });
			await until(() => ended, 8000, "terminal exit");
			return output;
		};
		expect(await shell("trm_gh", { token })).toContain(`LEN-${token.length}-${token.length} ask=${token.length + 1} other=0`);
		expect(await shell("trm_nogh")).toContain("LEN-0-0 ask=");
	});

	test("a wrong token is refused and the runner does not retry", async () => {
		const r = createTestRunner();
		let fatal = "";
		const link = r.runner.connect(stack.url, "yrn_not_a_real_token", { backoffMinMs: 40, onFatal: (reason) => (fatal = reason) });
		expect(link.waitUntilConnected(3000)).rejects.toThrow();
		await until(() => fatal !== "" || !link.connected, 3000);
		expect(link.connected).toBe(false);
		await r.stop();
	});

	test("a second process on the same token waits instead of taking the link; the same process reconnecting does take it", async () => {
		const { runnerId, token, test: first } = await stack.startRunner(alex, orgId, "shared-token");
		// Both processes run on the first one's machine (the runner is pinned to it).
		const device = () => loadDevice(first.dataDir, hostExec);
		const caps = () => ({ os: "darwin", arch: "arm64", hostname: "second-mac", cpus: 1, memBytes: 1, docker: null, gpu: [], display: false, driver: "process" as const, posixMode: "off" as const });
		const links = stack.api.deps.links;
		const before = links.capabilities(runnerId)!.hostname;

		// Another process (the background service beside a terminal's `yard runner start`): refused, and the first keeps the link.
		const second = new Link({ apiUrl: stack.url, token, registry: new RpcRegistry(), capabilities: caps, instance: "another-process", backoffMinMs: 40, device });
		second.start();
		await new Promise((resolve) => setTimeout(resolve, 1500));
		expect(second.connected).toBe(false);
		expect(links.capabilities(runnerId)!.hostname).toBe(before);
		expect((await links.call(runnerId, "runner.info", {})).cpus).toBeGreaterThan(0);
		second.stop();

		// A runner older than 0.5.0 sends no instance: it still replaces the connection, as before.
		const legacy = new Link({ apiUrl: stack.url, token, registry: new RpcRegistry(), capabilities: caps, instance: "", backoffMinMs: 40, device });
		legacy.start();
		await legacy.waitUntilConnected(5000);
		expect(links.capabilities(runnerId)!.hostname).toBe("second-mac");
		legacy.stop();
		expect((await alex.request(`/v1/orgs/${orgId}/runners/${runnerId}`, { method: "DELETE" })).status).toBe(200);
	});

	test("rotating the token of an online runner: it saves the new one, stays connected, the old one is refused and it reconnects with the new one", async () => {
		const { runnerId, token: old, test: r } = await stack.startRunner(alex, orgId, "rotating-01");
		const links = stack.api.deps.links;
		const rotated = await alex.json<{ token: string; delivered: boolean; fromEnv: boolean; command: string; runner: { online: boolean } }>(`/v1/orgs/${orgId}/runners/${runnerId}/rotate-token`, { method: "POST" });
		expect(rotated.delivered).toBe(true);
		expect(rotated.fromEnv).toBe(false);
		expect(rotated.token).not.toBe(old);
		expect(rotated.command).toContain(`--token ${rotated.token}`);
		// Still connected on the link it had, and the new token is on disk for the next start.
		expect(links.isOnline(runnerId)).toBe(true);
		expect((await links.call(runnerId, "runner.info", {})).cpus).toBeGreaterThan(0);
		const saved = loadPersistedConfig(r.dataDir)!;
		expect(saved.token).toBe(rotated.token);
		// Only hashes of the old one are kept, so an old RUNNER_TOKEN in the environment resolves to the new one.
		expect(JSON.stringify(saved)).not.toContain(old);
		expect(loadConfig({ RUNNER_DATA_DIR: r.dataDir, RUNNER_TOKEN: old, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1" }).token).toBe(rotated.token);
		expect(loadConfig({ RUNNER_DATA_DIR: r.dataDir, RUNNER_TOKEN: "yrn_some_other_token", RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1" }).token).toBe("yrn_some_other_token");

		// The old token no longer gets in.
		let fatal = "";
		const stale = new Link({ apiUrl: stack.url, token: old, registry: new RpcRegistry(), capabilities: () => r.runner.registry.dispatch("runner.info", {}) as never, instance: "stale", backoffMinMs: 40, onFatal: (reason) => (fatal = reason) });
		stale.start();
		await until(() => fatal !== "", 5000, "the old token to be refused");
		expect(fatal).toContain("rejected");
		stale.stop();

		// Dropped, the runner dials again with the new token and is back.
		links.drop(runnerId, "test");
		await until(() => !links.isOnline(runnerId), 5000, "drop");
		await until(() => links.isOnline(runnerId), 8000, "reconnect with the new token");
		expect(r.runner.link!.token).toBe(rotated.token);

		// Offline: the token is replaced all the same, and the answer says how to reconnect the machine.
		await r.runner.stop();
		await until(() => !links.isOnline(runnerId), 5000, "offline");
		const offline = await alex.json<{ token: string; delivered: boolean; command: string; installCommand: string; compose: { env: string } }>(`/v1/orgs/${orgId}/runners/${runnerId}/rotate-token`, { method: "POST" });
		expect(offline.delivered).toBe(false);
		// Installing carries no token; the enrolment command after it does.
		expect(offline.installCommand).not.toContain(offline.token);
		expect(offline.command).toContain(offline.token);
		expect(offline.compose.env).toContain(`RUNNER_TOKEN=${offline.token}`);
		let refused = "";
		const restarted = r.runner.connect(stack.url, rotated.token, { backoffMinMs: 40, onFatal: (reason) => (refused = reason) });
		await until(() => refused !== "", 5000, "the previous token to be refused");
		restarted.stop();
		expect((await alex.request(`/v1/orgs/${orgId}/runners/${runnerId}`, { method: "DELETE" })).status).toBe(200);
	});

	test("the runner reconnects after the API restarts", async () => {
		const [runner] = await listRunners(alex);
		await stack.restartApi();
		expect(stack.api.deps.links.isOnline(runner!.id)).toBe(false);
		await until(() => stack.api.deps.links.isOnline(runner!.id), 8000, "reconnect");
		const info = await stack.api.deps.links.call(runner!.id, "runner.info", {});
		expect(info.driver).toBe("process");
		expect((await listRunners(alex))[0]!.online).toBe(true);
	});

	test("only org admins manage runners; other orgs cannot see or remove them", async () => {
		const mallory = await stack.signUp("mallory@elsewhere.dev");
		const otherOrg = (await mallory.json<{ id: string }>("/v1/orgs", { json: { name: "Elsewhere" } })).id;
		const [runner] = await listRunners(alex);

		expect(await listRunners(mallory, otherOrg)).toEqual([]);
		expect((await mallory.request(`/v1/orgs/${orgId}/runners`)).status).toBe(404);
		// Through her own org, another org's runner is not found.
		expect((await mallory.request(`/v1/orgs/${otherOrg}/runners/${runner!.id}`, { method: "DELETE" })).status).toBe(404);
		expect((await mallory.request("/v1/admin/runners", { json: { name: "yard-standard" } })).status).toBe(403);

		const removed = await alex.request(`/v1/orgs/${orgId}/runners/${runner!.id}`, { method: "DELETE" });
		expect(removed.status).toBe(200);
		await until(() => !stack.api.deps.links.isOnline(runner!.id), 5000, "disconnect");
		expect(await listRunners(alex)).toEqual([]);
	});
});

describe("runner device pinning", () => {
	type Listed = { id: string; online: boolean; device: { state: string; hostname: string | null; change: { hostname: string; waiting: boolean } | null } | null };
	const runnerOf = async (id: string) => (await alex.json<{ runners: Listed[] }>(`/v1/orgs/${orgId}/runners`)).runners.find((r) => r.id === id)!;
	/** A runner process on another machine, with the given token. `copyFrom` copies a data directory (and its device key) first. */
	const elsewhere = (token: string, machine: string, copyFrom?: string) => {
		const r = createTestRunner();
		if (copyFrom) copyFileSync(join(copyFrom, "device.key"), join(r.dataDir, "device.key"));
		r.runner.deviceOverride = { machineId: machine, hostname: machine };
		let fatal = "";
		const link = r.runner.connect(stack.url, token, { backoffMinMs: 40, onFatal: (reason) => (fatal = reason) });
		return { r, link, fatal: () => fatal };
	};

	test("the first connection pins the runner to its machine", async () => {
		const { runnerId } = await stack.startRunner(alex, orgId, "pinned-01");
		const listed = await runnerOf(runnerId);
		expect(listed.device).toMatchObject({ state: "pinned", change: null });
		expect(listed.device!.hostname).toBeTruthy();
	});

	test("a copied data directory on another machine is held until an admin approves it, then goes live without reconnecting", async () => {
		const { runnerId, token, test: original } = await stack.startRunner(alex, orgId, "moving-01");
		const links = stack.api.deps.links;
		// The machine is replaced: the runner's data directory is copied to a new one and started there.
		await original.stop();
		await until(() => !links.isOnline(runnerId), 5000, "the old machine to go");
		const moved = elsewhere(token, "new-machine", original.dataDir);
		await until(() => moved.link.pendingApproval, 5000, "the new machine to be held");
		expect(links.isOnline(runnerId)).toBe(false);
		expect(links.call(runnerId, "runner.info", {})).rejects.toMatchObject({ code: "runner_offline" });
		const held = await runnerOf(runnerId);
		expect(held.device).toMatchObject({ state: "pending", change: { hostname: "new-machine", waiting: true } });
		const notes = await alex.json<{ notifications: { title: string }[] }>("/v1/notifications");
		expect(notes.notifications.some((n) => n.title.includes("moving-01 connected from another machine"))).toBe(true);
		// Still held after a while: it is kept alive, and given nothing.
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(moved.link.pendingApproval).toBe(true);

		const approved = await alex.json<Listed>(`/v1/orgs/${orgId}/runners/${runnerId}/device/approve`, { method: "POST" });
		expect(approved.device).toMatchObject({ state: "pinned", hostname: "new-machine", change: null });
		await until(() => links.isOnline(runnerId), 5000, "the approved machine to go live");
		// The same connection, never a new one: its welcome follows the attach by a few milliseconds.
		await until(() => moved.link.connected, 2000, "the held connection to be welcomed");
		expect(moved.link.pendingApproval).toBe(false);
		expect((await links.call(runnerId, "runner.info", {})).cpus).toBeGreaterThan(0);
		await moved.r.stop();
	});

	test("a rejected machine is closed and refused from then on; the pinned one keeps working", async () => {
		const { runnerId, token } = await stack.startRunner(alex, orgId, "guarded-01");
		const links = stack.api.deps.links;
		const intruder = elsewhere(token, "stranger");
		await until(() => intruder.link.pendingApproval, 5000, "the stranger to be held");
		expect(links.isOnline(runnerId)).toBe(true);
		await alex.json(`/v1/orgs/${orgId}/runners/${runnerId}/device/reject`, { method: "POST" });
		await until(() => intruder.fatal() !== "", 5000, "the stranger to be refused");
		expect(intruder.fatal()).toContain("refused this machine");
		await intruder.r.stop();
		// The same machine again (same device key, same machine id): refused at once, with nothing to decide.
		const again = elsewhere(token, "stranger", intruder.r.dataDir);
		await until(() => again.fatal() !== "", 5000, "the stranger to be refused again");
		await again.r.stop();
		expect((await runnerOf(runnerId)).device!.state).toBe("pinned");
		expect((await links.call(runnerId, "runner.info", {})).cpus).toBeGreaterThan(0);
		// Nothing waits any more.
		expect((await alex.request(`/v1/orgs/${orgId}/runners/${runnerId}/device/approve`, { method: "POST" })).status).toBe(409);
	});

	test("after Reset device the next machine is pinned on trust", async () => {
		const { runnerId, token, test: original } = await stack.startRunner(alex, orgId, "reset-01");
		await original.stop();
		const reset = await alex.json<Listed>(`/v1/orgs/${orgId}/runners/${runnerId}/device/reset`, { method: "POST" });
		expect(reset.device!.state).toBe("unpinned");
		const next = elsewhere(token, "fresh-machine");
		await next.link.waitUntilConnected(5000);
		expect((await runnerOf(runnerId)).device).toMatchObject({ state: "pinned", hostname: "fresh-machine" });
		await next.r.stop();
	});

	test("a runner that cannot prove a device connects unpinned, but never to a runner that is pinned", async () => {
		const caps = () => ({ os: "linux", arch: "x64", hostname: "old-runner", cpus: 1, memBytes: 1, docker: null, gpu: [], display: false, driver: "process" as const, posixMode: "off" as const });
		const fresh = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "legacy-01" } });
		const legacy = new Link({ apiUrl: stack.url, token: fresh.token, registry: new RpcRegistry(), capabilities: caps, backoffMinMs: 40 });
		legacy.start();
		await legacy.waitUntilConnected(5000);
		expect((await runnerOf(fresh.runner.id)).device!.state).toBe("unpinned");
		legacy.stop();

		const { token } = await stack.startRunner(alex, orgId, "pinned-02");
		let fatal = "";
		const sneaky = new Link({ apiUrl: stack.url, token, registry: new RpcRegistry(), capabilities: caps, backoffMinMs: 40, onFatal: (reason) => (fatal = reason) });
		sneaky.start();
		await until(() => fatal !== "", 5000, "an unproven connection to a pinned runner to be refused");
		sneaky.stop();
	});

	test("a forged proof is refused", async () => {
		const { token, test: original } = await stack.startRunner(alex, orgId, "forged-01");
		const real = await loadDevice(original.dataDir, hostExec);
		let closed = 0;
		const forger = new Link({
			apiUrl: stack.url,
			token,
			registry: new RpcRegistry(),
			capabilities: () => original.runner.registry.dispatch("runner.info", {}) as never,
			instance: "forger",
			backoffMinMs: 40,
			// Claims the pinned machine's key without holding it.
			device: async () => ({ info: real.info, sign: async () => Buffer.alloc(64, 7).toString("base64") }),
			onDisconnected: () => closed++,
		});
		forger.start();
		await until(() => closed > 0, 5000, "the forged proof to be refused");
		expect(forger.connected).toBe(false);
		forger.stop();
	});
});

describe("official runners", () => {
	test("an instance admin registers one and every org sees it", async () => {
		const strict = await bootStack({ IGNORE_INITIAL_ADMIN: "force" });
		const root = await strict.signUp("root@useyard.app");
		expect((await root.request("/v1/admin/claim", { method: "POST", json: {} })).status).toBe(200);
		const created = await root.json<{ runner: { id: string; kind: string }; command: string; token: string }>("/v1/admin/runners", { json: { name: "yard-gpu", tier: "pro" } });
		expect(created.runner.kind).toBe("official-pro");
		expect(created.command).toContain(`--token ${created.token}`);
		const someone = await strict.signUp("someone@example.com");
		const org = (await someone.json<{ id: string }>("/v1/orgs", { json: { name: "Some Org" } })).id;
		expect((await listRunners(someone, org)).map((r) => r.name)).toEqual(["yard-gpu"]);
		// It is not theirs to remove.
		expect((await someone.request(`/v1/orgs/${org}/runners/${created.runner.id}`, { method: "DELETE" })).status).toBe(404);
		// Nor to rotate; the instance admin can, and gets the commands for a runner that is not connected.
		expect((await someone.request(`/v1/orgs/${org}/runners/${created.runner.id}/rotate-token`, { method: "POST" })).status).toBe(404);
		expect((await someone.request(`/v1/admin/runners/${created.runner.id}/rotate-token`, { method: "POST" })).status).toBe(403);
		const rotated = await root.json<{ token: string; delivered: boolean; command: string }>(`/v1/admin/runners/${created.runner.id}/rotate-token`, { method: "POST" });
		expect(rotated.delivered).toBe(false);
		expect(rotated.token).not.toBe(created.token);
		// The token is stored only as a hash.
		const rows = await strict.api.deps.db.query.runner.findMany();
		expect(JSON.stringify(rows)).not.toContain(created.token);
		expect(JSON.stringify(rows)).not.toContain(rotated.token);
		await strict.stop();
	});
});

describe("keeping the link alive", () => {
	/** A stand-in API: welcomes the runner, then stays quiet. It never pings; it answers pings only when told to. */
	function quietApi(answerPings: boolean) {
		let connections = 0;
		const server = Bun.serve({
			port: 0,
			fetch(req, srv) {
				return srv.upgrade(req) ? undefined : new Response("no", { status: 400 });
			},
			websocket: {
				open() {
					connections++;
				},
				message(ws, raw) {
					const message = JSON.parse(String(raw)) as { type: string; t?: number };
					if (message.type === "hello") ws.send(JSON.stringify({ type: "welcome", runnerId: "rnr_quiet", serverTime: new Date().toISOString() }));
					else if (message.type === "ping" && answerPings) ws.send(JSON.stringify({ type: "pong", t: message.t }));
				},
			},
		});
		return { url: `http://localhost:${server.port}`, connections: () => connections, stop: () => server.stop(true) };
	}
	const capabilities = () => ({ os: "linux", arch: "x64", hostname: "test", cpus: 1, memBytes: 1, docker: null, gpu: [], driver: "process" as const, posixMode: "off" as const }) as never;
	const timings = { backoffMinMs: 20, pingEveryMs: 40, silenceMs: 200, watchdogEveryMs: 20 };

	test("an idle link stays up on the runner's own pings", async () => {
		const api = quietApi(true);
		const link = new Link({ apiUrl: api.url, token: "t", registry: new RpcRegistry(), capabilities, ...timings });
		link.start();
		await link.waitUntilConnected(5000);
		// Several silence windows pass with nothing to do.
		await new Promise((resolve) => setTimeout(resolve, 900));
		expect(link.connected).toBe(true);
		expect(api.connections()).toBe(1);
		link.stop();
		api.stop();
	});

	test("a link that went dead is dropped and dialled again", async () => {
		const api = quietApi(false);
		const link = new Link({ apiUrl: api.url, token: "t", registry: new RpcRegistry(), capabilities, ...timings });
		link.start();
		await link.waitUntilConnected(5000);
		await until(() => api.connections() >= 3, 8000, "reconnects after silence");
		link.stop();
		api.stop();
	});
});
