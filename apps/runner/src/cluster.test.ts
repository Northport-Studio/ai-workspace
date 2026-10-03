/**
 * Two API processes on one database (CLUSTER=memory: the bus runs inside this
 * test process). A runner's link lives on one of them; the other sees it
 * online, forwards calls to it, and hears the hub events published there.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

const KEY = Buffer.alloc(32, 7).toString("base64");
let stack: TestStack;
let other: Awaited<ReturnType<TestStack["addApi"]>>;
let alex: Person;
let orgId: string;
let runnerId: string;

/** The same person's requests, sent to the second process. */
const onOther = (path: string, init: { method?: string; json?: unknown } = {}) =>
	fetch(`${other.url}${path}`, {
		method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
		headers: { origin: ORIGIN, cookie: alex.cookie, ...(init.json !== undefined ? { "content-type": "application/json" } : {}) },
		body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
	});

beforeAll(async () => {
	const group = `cluster-${crypto.randomUUID()}`;
	stack = await bootStack({ CLUSTER: "memory", CLUSTER_GROUP: group, MASTER_KEY: KEY });
	other = await stack.addApi();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	({ runnerId } = await stack.startRunner(alex, orgId));
});
afterAll(() => stack.stop());

describe("several API processes", () => {
	test("the other process sees the runner online and forwards calls to the process that holds it", async () => {
		await until(() => other.deps.links.isOnline(runnerId), 5000, "the other process to hear the runner is online");
		expect(other.deps.links.isLocal(runnerId)).toBe(false);
		const info = await other.deps.links.call(runnerId, "runner.info", {});
		expect(info.cpus).toBeGreaterThan(0);
		// Through the API too: a workspace made on the other process is provisioned on the runner held by the first.
		const created = await onOther(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } });
		expect(created.status).toBe(200);
		const { id } = (await created.json()) as { id: string };
		await until(async () => ((await (await onOther(`/v1/workspaces/${id}`)).json()) as { status: string }).status === "ready", 15_000, "the workspace to be ready");
		const files = await onOther(`/v1/workspaces/${id}/fs/files?scope=workspace`);
		expect(files.status).toBe(200);
	});

	test("hub events reach subscribers on every process", async () => {
		const received: string[] = [];
		stack.api.deps.broker.subscribe("ws:ws_cluster_probe", { send: (text) => received.push(text) });
		other.deps.broker.publish("ws:ws_cluster_probe", "notification", { hello: "from the other process" });
		await until(() => received.length > 0, 5000, "the event to cross processes");
		expect(JSON.parse(received[0]!)).toMatchObject({ name: "notification", payload: { hello: "from the other process" } });
	});

	test("a stream cannot be opened from a process that does not hold the runner, and says so", async () => {
		const tried = other.deps.links.openStream(runnerId, "pty.open", { workspaceId: "ws_none", terminalId: "trm_x", cols: 80, rows: 24 });
		await expect(tried).rejects.toMatchObject({ code: "runner_elsewhere", status: 409 });
	});

	test("internal calls must be signed", async () => {
		const res = await fetch(`${stack.url}/internal/runner-call`, { method: "POST", headers: { "x-yard-internal": "00" }, body: JSON.stringify({ runnerId, method: "runner.info", params: {}, timeoutMs: 1000 }) });
		expect(res.status).toBe(403);
	});

	test("a machine held on one process is let in when an admin approves it on another", async () => {
		const { copyFileSync } = await import("node:fs");
		const { join } = await import("node:path");
		const { createTestRunner } = await import("./testing/harness.ts");
		const { runnerId: id, token, test: original } = await stack.startRunner(alex, orgId, "moving-cluster");
		await original.stop();
		await until(() => !stack.api.deps.links.isLocal(id), 5000, "the first machine to go");
		const moved = createTestRunner();
		copyFileSync(join(original.dataDir, "device.key"), join(moved.dataDir, "device.key"));
		moved.runner.deviceOverride = { machineId: "elsewhere", hostname: "elsewhere" };
		const link = moved.runner.connect(stack.url, token, { backoffMinMs: 40 });
		await until(() => link.pendingApproval, 5000, "the new machine to be held on the first process");
		expect((await onOther(`/v1/orgs/${orgId}/runners/${id}/device/approve`, { method: "POST", json: {} })).status).toBe(200);
		await until(() => link.connected, 5000, "the held connection to be let in on the first process");
		await moved.stop();
	});

	test("when the process holding the runner lets it go, the others stop forwarding to it", async () => {
		stack.api.deps.links.drop(runnerId, "test");
		await until(() => !other.deps.links.isOnline(runnerId) || other.deps.links.isLocal(runnerId), 5000, "the other process to hear the runner left");
	});
});
