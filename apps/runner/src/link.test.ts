import { afterAll, beforeAll, describe, expect, test } from "bun:test";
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

	test("a wrong token is refused and the runner does not retry", async () => {
		const r = createTestRunner();
		let fatal = "";
		const link = r.runner.connect(stack.url, "yrn_not_a_real_token", { backoffMinMs: 40, onFatal: (reason) => (fatal = reason) });
		expect(link.waitUntilConnected(3000)).rejects.toThrow();
		await until(() => fatal !== "" || !link.connected, 3000);
		expect(link.connected).toBe(false);
		await r.stop();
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

describe("official runners", () => {
	test("an instance admin registers one and every org sees it", async () => {
		const strict = await bootStack({ ADMIN_EMAILS: "root@useyard.app" });
		const root = await strict.signUp("root@useyard.app");
		const created = await root.json<{ runner: { id: string; kind: string }; command: string; token: string }>("/v1/admin/runners", { json: { name: "yard-gpu", tier: "pro" } });
		expect(created.runner.kind).toBe("official-pro");
		expect(created.command).toContain(`--token ${created.token}`);
		const someone = await strict.signUp("someone@example.com");
		const org = (await someone.json<{ id: string }>("/v1/orgs", { json: { name: "Some Org" } })).id;
		expect((await listRunners(someone, org)).map((r) => r.name)).toEqual(["yard-gpu"]);
		// It is not theirs to remove.
		expect((await someone.request(`/v1/orgs/${org}/runners/${created.runner.id}`, { method: "DELETE" })).status).toBe(404);
		// The token is stored only as a hash.
		const rows = await strict.api.deps.db.query.runner.findMany();
		expect(JSON.stringify(rows)).not.toContain(created.token);
		await strict.stop();
	});
});
