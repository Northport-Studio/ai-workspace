/**
 * Updating a busy runner from the app, with a real API, a real runner and the scripted agent: what runs is listed (to
 * the people who may see it), the update refuses without a yes and says what runs, and "Stop and update" updates
 * anyway; the agent turn it cut off carries on by itself once the runner is back, with the workspace's "carry on
 * interrupted work" off. The install itself is stood in for: it is `yard update`'s, tested in `update.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat } from "@yard/shared/contract";
import { currentToken } from "./persist.ts";
import { RpcError } from "./rpc.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let outsider: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; token: string; test: TestRunner };
const restarted: TestRunner[] = [];

const chatOf = (id: string) => alex.json<Chat>(`/v1/chats/${id}`);

/** Stands in for `yard update` (cli.ts): refuses while busy unless forced, as the real one does. */
function standInUpdate(test: TestRunner, calls: boolean[]): void {
	test.runner.selfUpdate = async (force = false) => {
		calls.push(force);
		if (!force && test.runner.boxes.anyBusy()) throw new RpcError("runner_busy", "A command or an agent turn is running on this runner. Try again when it is idle.");
		return { from: "0.25.1", to: "0.26.0", restart: "self" as const };
	};
}

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	outsider = await stack.signUp("eve@elsewhere.dev", "Eve");
	await outsider.json("/v1/orgs", { json: { name: "Elsewhere" } });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
}, 90_000);

afterAll(async () => {
	for (const r of restarted) await r.stop();
	await stack?.stop();
});

describe("updating a busy runner", () => {
	test("Update when idle answers at once, waits for the last hold to end, then installs; a waiting update can be cancelled", async () => {
		const calls: boolean[] = [];
		standInUpdate(runner.test, calls);
		const base = `/v1/orgs/${orgId}/runners/${runner.runnerId}`;
		const pending = async () => (await alex.json<{ runners: { id: string; updatePending: boolean }[] }>(`/v1/orgs/${orgId}/runners`)).runners.find((r) => r.id === runner.runnerId)?.updatePending;

		// A command runs: the update waits instead of refusing, and the runner says so.
		let release = runner.test.runner.boxes.hold(wsId, { kind: "cli", workspaceId: wsId });
		expect(await alex.json<{ pending: boolean }>(`${base}/update`, { method: "POST", json: { whenIdle: true } })).toEqual({ pending: true });
		expect(calls).toEqual([]);
		await until(async () => (await pending()) === true, 10_000, "updatePending on the runner");

		// Cancelled: the hold ends and nothing installs.
		await alex.json(`${base}/cancel-update`, { method: "POST" });
		expect(runner.test.runner.updatePending).toBe(false);
		expect(await pending()).toBe(false);
		release();
		await Bun.sleep(50);
		expect(calls).toEqual([]);

		// Asked again: two holds, the update installs once the last one ends.
		release = runner.test.runner.boxes.hold(wsId, { kind: "cli", workspaceId: wsId });
		const second = runner.test.runner.boxes.hold(wsId, { kind: "background", workspaceId: wsId });
		expect(await alex.json<{ pending: boolean }>(`${base}/update`, { method: "POST", json: { whenIdle: true } })).toEqual({ pending: true });
		release();
		await Bun.sleep(50);
		expect(calls).toEqual([]);
		second();
		await until(() => Promise.resolve(calls.length === 1), 5_000, "the install");
		expect(calls).toEqual([false]);
		expect(runner.test.runner.updatePending).toBe(false);
		await until(async () => (await pending()) === false, 10_000, "updatePending cleared");
	}, 60_000);

	test("its work is listed, the update asks first, and Stop and update carries the cut-off turn on once the runner is back", async () => {
		const calls: boolean[] = [];
		standInUpdate(runner.test, calls);
		// Carrying on interrupted work is off for the workspace: the update carries its turn on all the same.
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoResume: false } });
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: "@@say working on it\n@@sleep 60000\n@@say never reached" } });
		await until(async () => !!(await chatOf(chat.id)).live?.text.includes("working on it"), 15_000, "the turn to run");

		// What runs: the turn, in its workspace and chat. Nobody outside the organization sees it.
		const busy = await alex.json<{ work: { kind: string; workspace: { id: string; name: string } | null; chatId: string | null; since: string }[]; hidden: number }>(`/v1/orgs/${orgId}/runners/${runner.runnerId}/busy`);
		expect(busy.work).toEqual([expect.objectContaining({ kind: "turn", workspace: expect.objectContaining({ id: wsId, name: "Asset library" }), chatId: chat.id })]);
		expect(busy.hidden).toBe(0);
		expect((await outsider.request(`/v1/orgs/${orgId}/runners/${runner.runnerId}/busy`)).status).toBe(404);

		// Without a yes it refuses, and says what runs.
		const refused = await alex.request(`/v1/orgs/${orgId}/runners/${runner.runnerId}/update`, { method: "POST", json: {} });
		expect(refused.status).toBe(409);
		const body = (await refused.json()) as { code: string; work: { kind: string; chatId: string }[] };
		expect(body.code).toBe("runner_busy");
		expect(body.work).toEqual([expect.objectContaining({ kind: "turn", chatId: chat.id })]);

		// Stop and update: it updates anyway.
		const started = await alex.json<{ to: string }>(`/v1/orgs/${orgId}/runners/${runner.runnerId}/update`, { method: "POST", json: { force: true } });
		expect(started.to).toBe("0.26.0");
		expect(calls).toEqual([false, true]);

		// The update restarts the runner: the process goes, and comes back on the same data directory.
		await runner.test.stop();
		await until(() => !stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner gone");
		const again = createTestRunner({ RUNNER_DATA_DIR: runner.test.dataDir });
		restarted.push(again);
		// As a real restart does: the token the setup token was swapped for, from the data directory.
		await again.runner.connect(stack.api.url, currentToken(runner.test.dataDir, runner.token), { backoffMinMs: 40 }).waitUntilConnected(10_000);
		runner = { ...runner, test: again };

		// The turn carries on by itself, told it was cut off, not sent the message again.
		await until(async () => (await chatOf(chat.id)).messages.some((m) => m.role === "agent" && m.text.includes("Your previous turn was cut off")), 60_000, "the turn to carry on");
		const after = await chatOf(chat.id);
		expect(after.messages.filter((m) => m.role === "agent" && m.text.includes("never reached"))).toHaveLength(0);
	}, 180_000);
});
