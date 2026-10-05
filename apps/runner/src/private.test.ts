/**
 * Private content mode: the runner, not the API, keeps content off the link. With it on, every call classified
 * `content` in `direct/policy.ts` is refused when it comes from the API, and still served to the direct server.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runnerMethods, runnerStreams } from "@yard/shared/protocol";
import { loadConfig } from "./config.ts";
import { classify, methodPolicy, streamPolicy } from "./direct/policy.ts";
import { savePersistedConfig } from "./persist.ts";
import { RpcError, type StreamContext } from "./rpc.ts";
import { createTestRunner } from "./testing/harness.ts";
import { bootStack } from "./testing/stack.ts";

const priv = createTestRunner({ RUNNER_PRIVATE: "1" });
const open = createTestRunner();
afterAll(async () => {
	await priv.stop();
	await open.stop();
});

const stream = (): StreamContext => ({ sid: "s1", write() {}, end() {}, onData() {}, onEnd() {} });

async function codeOf(run: () => Promise<unknown>): Promise<string> {
	try {
		await run();
		return "ok";
	} catch (err) {
		return err instanceof RpcError ? err.code : String(err);
	}
}

describe("private content mode", () => {
	test("every registered method and stream is classified", () => {
		const missing = priv.runner.registry.names().filter((name) => classify(name) === undefined);
		expect(missing).toEqual([]);
		// And the policy names nothing the protocol does not have.
		expect(Object.keys(methodPolicy).sort()).toEqual(Object.keys(runnerMethods).sort());
		expect(Object.keys(streamPolicy).sort()).toEqual(Object.keys(runnerStreams).sort());
	});

	test("content calls from the API are refused with private_runner", async () => {
		const ws = { workspaceId: "ws_x" };
		const root = { root: { workspaceId: "ws_x" } };
		const r = priv.runner.registry;
		expect(await codeOf(() => r.dispatch("fs.read", { ...root, path: "a.txt" }))).toBe("private_runner");
		expect(await codeOf(() => r.dispatch("git.diff", { ...root, target: "working" }))).toBe("private_runner");
		expect(await codeOf(() => r.dispatch("doc.load", { ...ws, container: null }))).toBe("private_runner");
		expect(await codeOf(() => r.dispatch("conflict.read", { ...ws, id: "c1" }))).toBe("private_runner");
		expect(await codeOf(() => r.openStream("pty.open", { ...ws, terminalId: "t1", cols: 80, rows: 24 }, stream()))).toBe("private_runner");
		expect(await codeOf(() => r.openStream("agent.turn", {}, stream()))).toBe("private_runner");
		// Whatever the runner does not know is refused too, before anything else is said about it.
		expect(await codeOf(() => r.dispatch("fs.readEverything", {}))).toBe("private_runner");
	});

	test("control calls still work, and content is still served to the direct server", async () => {
		const r = priv.runner.registry;
		expect(await codeOf(() => r.dispatch("runner.info", {}))).toBe("ok");
		expect(await codeOf(() => r.dispatch("workspace.list", {}))).toBe("ok");
		// Past the policy: the workspace does not exist, which is a different refusal.
		const direct = await codeOf(() => r.dispatch("fs.read", { root: { workspaceId: "ws_x" }, path: "a.txt" }, "direct"));
		expect(direct).not.toBe("private_runner");
	});

	test("a runner that is not private serves content on the link as before", async () => {
		const code = await codeOf(() => open.runner.registry.dispatch("fs.read", { root: { workspaceId: "ws_x" }, path: "a.txt" }));
		expect(code).not.toBe("private_runner");
	});

	test("the choice is saved on the machine, and the environment wins over it", () => {
		const dataDir = mkdtempSync(join(tmpdir(), "yard-private-"));
		try {
			const env = { RUNNER_DATA_DIR: dataDir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1" };
			expect(loadConfig(env).privateContent).toBe(false);
			savePersistedConfig(dataDir, { private: true });
			expect(loadConfig(env).privateContent).toBe(true);
			expect(loadConfig({ ...env, RUNNER_PRIVATE: "0" }).privateContent).toBe(false);
		} finally {
			rmSync(dataDir, { recursive: true, force: true });
		}
	});
});

describe("private content mode over a real link", () => {
	test("the runner says it is private in hello, and the Runners page shows it", async () => {
		const stack = await bootStack();
		try {
			const alex = await stack.signUp("alex@northport.dev", "Alex Kim");
			const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
			const created = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "vault-01" } });
			await priv.runner.connect(stack.url, created.token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
			const { runners } = await alex.json<{ runners: { id: string; private: boolean }[] }>(`/v1/orgs/${orgId}/runners`);
			expect(runners.find((r) => r.id === created.runner.id)?.private).toBe(true);
		} finally {
			await stack.stop();
		}
	});
});
