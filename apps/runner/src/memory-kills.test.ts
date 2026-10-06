import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat, ChatMessage } from "@yard/shared/contract";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

/**
 * A command killed for memory in a box, end to end with the process driver's stand-in cgroup: the box's hook names
 * it in the command's output, the runner reports `box.oom`, the chat of the turn running in that box gets one line
 * (and nobody else's chat does), and the next turn's prompt carries it. And an agent CLI that exits 137 is said to be
 * killed for memory only when it was.
 */

let stack: TestStack;
let alex: Person;
let hannah: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };

const chatOf = (who: Person, id: string) => who.json<Chat>(`/v1/chats/${id}`);
const say = (who: Person, chatId: string, text: string) => who.request(`/v1/chats/${chatId}/messages`, { json: { text } });
const lastAgent = (chat: Chat): ChatMessage => chat.messages.filter((m) => m.role === "agent").at(-1)!;
const memoryLines = (chat: Chat) => chat.messages.filter((m) => m.role === "system" && m.memory);
async function settled(who: Person, chatId: string, ms = 20_000): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(who, chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live;
	}, ms, "the turn to end");
	return chatOf(who, chatId);
}

/** A bash command that raises the stand-in cgroup's kill count and dies as the killed command would. */
const KILLED = `bash -c 'n=$(sed -n "s/^oom_kill //p" "$YARD_OOM_CGROUP/memory.events"); printf "oom 1\\noom_kill %d\\n" $((n + 1)) > "$YARD_OOM_CGROUP/memory.events"; exit 137'`;

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId, undefined, { RUNNER_OOM_POLL_MS: "100" });
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
afterAll(async () => {
	await stack.stop();
});

describe("memory kills", () => {
	let chatId: string;

	test("a command killed during a turn: named in its output, one line in that turn's chat only, kept, and told to the next turn", async () => {
		// Hannah wrote in her own chat of the same workspace: a box's recent chats would include hers.
		const theirs = (await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id;
		await say(hannah, theirs, "@@say hello");
		await settled(hannah, theirs);

		chatId = (await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id;
		await say(alex, chatId, `@@run ${KILLED}\n@@sleep 1500\n@@say carried on`);
		const after = await settled(alex, chatId);

		// The command's own output names the kill (yard-oom.sh), so the agent saw it in the tool result.
		const step = lastAgent(after).activity.find((a) => a.kind === "run");
		expect(JSON.stringify(step)).toContain("was killed: the box hit its 256 MB memory limit (peak 256 MB). Run the tests in smaller batches or one file at a time.");

		const lines = memoryLines(after);
		expect(lines).toHaveLength(1);
		expect(lines[0]!.memory).toEqual({ command: expect.stringContaining("exit 137"), limitBytes: 268435456, peakBytes: 268431360 });
		expect(lines[0]!.text).toMatch(/^`n=\$\(sed .*exit 137` was killed: the box hit its 256 MB memory limit \(peak 256 MB\)\.$/);
		// Posted while the turn ran, so before its reply.
		expect(after.messages.indexOf(lines[0]!)).toBeLessThan(after.messages.indexOf(lastAgent(after)));
		expect(memoryLines(await chatOf(hannah, theirs))).toHaveLength(0);

		const kept = (await stack.api.deps.db.query.boxOomKill.findMany()).filter((k) => k.workspaceId === wsId);
		expect(kept).toEqual([expect.objectContaining({ containerId: null, command: expect.stringContaining("exit 137"), limitBytes: 268435456, peakBytes: 268431360 })]);

		// The next turn's prompt carries the line, as Yard's.
		await say(alex, chatId, "@@history");
		const next = await settled(alex, chatId);
		expect(lastAgent(next).text).toContain("Yard:");
		expect(lastAgent(next).text).toContain("was killed: the box hit its 256 MB memory limit (peak 256 MB).");
	}, 90_000);

	test("an exit 137 from kill -9 names no memory: no line in the output, none in the chat", async () => {
		await say(alex, chatId, "@@run bash -c 'sleep 30 & kill -9 $!; wait $!'\n@@sleep 800\n@@say ok");
		const after = await settled(alex, chatId);
		expect(JSON.stringify(lastAgent(after).activity)).not.toContain("yard:");
		expect(memoryLines(after)).toHaveLength(1);
	}, 60_000);

	test("the agent CLI killed for memory says so with limit and peak; killed otherwise it does not mention memory", async () => {
		await say(alex, chatId, "@@say starting\n@@oom");
		const oom = await settled(alex, chatId);
		expect(lastAgent(oom).error?.message).toBe("The agent was killed: the box hit its 256 MB memory limit (peak 256 MB).");
		// The turn's error said it: no second line about "a process in the box".
		await Bun.sleep(1500);
		expect(memoryLines(await chatOf(alex, chatId))).toHaveLength(1);

		await say(alex, chatId, "@@say starting\n@@sigkill");
		const killed = await settled(alex, chatId);
		expect(lastAgent(killed).error?.message).toBe("The agent was stopped or killed (exit 137), not for lack of memory.");
	}, 60_000);
});
