import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat, ChatMessage, Container, Runner, RunnerQueue } from "@yard/shared/contract";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until, plainChat } from "./testing/stack.ts";

/**
 * The runner's load gate seen from the chat: a turn held for load says so and where it is, the line follows it to
 * the start; boxes paused under load come back; an account out of AI usage holds its turns instead of failing them;
 * failed turns are retried one at a time or all at once; and hundreds of projects run through one runner in turn.
 */

let stack: TestStack;
let alex: Person;
let hannah: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };

const chatOf = (who: Person, id: string) => who.json<Chat>(`/v1/chats/${id}`);
const say = (who: Person, chatId: string, text: string) => who.request(`/v1/chats/${chatId}/messages`, { json: { text } });
const lastAgent = (chat: Chat): ChatMessage | undefined => chat.messages.filter((m) => m.role === "agent").at(-1);
const workspaceChat = async (who: Person) => (await plainChat<Chat>(who, wsId)).id;
async function settled(who: Person, chatId: string, ms = 20_000): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(who, chatId);
		return c.status !== "running" && c.queue.filter((q) => !q.held).length === 0 && !c.live;
	}, ms, "the turn to end");
	return chatOf(who, chatId);
}

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId, "busy-runner", { RUNNER_AGENT_SETTLE_MS: "20", RUNNER_AGENT_LOAD_SETTLE_MS: "100" });
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
}, 60_000);

afterAll(() => stack.stop());

describe("runner load", () => {
	// Who may change them is the API's authorization matrix (apps/api/src/v1/authz.test.ts).
	test("load settings are 90/90 by default and change without a restart", async () => {
		const [listed] = (await alex.json<{ runners: Runner[] }>(`/v1/orgs/${orgId}/runners`)).runners.filter((r) => r.id === runner.runnerId);
		expect(listed!.load).toEqual({ cpuThreshold: 90, memoryThreshold: 90, hysteresis: 10, maxQueueWaitMinutes: null, autoPauseIdleBoxes: true, busyIdleMinutes: 5 });
		expect(runner.test.runner.load.settings.cpuThreshold).toBe(90);

		const changed = await alex.json<Runner>(`/v1/orgs/${orgId}/runners/${runner.runnerId}`, { method: "PATCH", json: { load: { cpuThreshold: 75, memoryThreshold: 80 } } });
		expect(changed.load).toMatchObject({ cpuThreshold: 75, memoryThreshold: 80, hysteresis: 10 });
		expect(runner.test.runner.load.settings).toMatchObject({ cpuThreshold: 75, memoryThreshold: 80 });

		await alex.json(`/v1/orgs/${orgId}/runners/${runner.runnerId}`, { method: "PATCH", json: { load: { cpuThreshold: 90, memoryThreshold: 90 } } });
		expect(runner.test.runner.load.settings.cpuThreshold).toBe(90);
	});

	test("a turn held for load says why and where it is in the chat, and the line follows it to the start", async () => {
		const chatId = await workspaceChat(alex);
		runner.test.runner.load.force({ cpuPercent: 94, memPercent: 40 });
		try {
			await say(alex, chatId, "@@say through");
			await until(async () => (await chatOf(alex, chatId)).messages.some((m) => m.load?.state === "queued"), 10_000, "the load line");
			const held = await chatOf(alex, chatId);
			const line = held.messages.find((m) => m.load?.state === "queued")!;
			expect(line.text).toBe("The computer is under heavy load (CPU 94%, memory 40%). Your message is queued (position 1) and will start automatically.");
			expect(held.live).toMatchObject({ queuedPosition: 1, queuedReason: "load", load: { cpuPercent: 94, memPercent: 40 } });
			const queue = await alex.json<RunnerQueue>(`/v1/workspaces/${wsId}/runner-queue`);
			expect(queue.entries).toEqual([expect.objectContaining({ chatId, state: "queued", reason: "load", position: 1 })]);

			// Start now asks first while the runner is overloaded.
			const refused = await alex.request(`/v1/chats/${chatId}/start-now`, { method: "POST" });
			expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([409, "runner_overloaded"]);

			runner.test.runner.load.force({ cpuPercent: 30, memPercent: 40 });
			const after = await settled(alex, chatId);
			expect(lastAgent(after)!.text).toBe("through");
			// The same line, rewritten: not a second one.
			const lines = after.messages.filter((m) => m.load);
			expect(lines.filter((m) => m.id === line.id)).toEqual([expect.objectContaining({ text: "The computer's load is back to normal. Your message has started.", load: { state: "started" } })]);
			expect(lines.filter((m) => m.load?.state === "queued")).toEqual([]);
		} finally {
			runner.test.runner.load.force({ cpuPercent: 0, memPercent: 0 });
		}
	}, 60_000);

	test("Start now under load runs the turn once confirmed", async () => {
		const chatId = await workspaceChat(alex);
		runner.test.runner.load.force({ cpuPercent: 10, memPercent: 96 });
		try {
			await say(alex, chatId, "@@say forced");
			await until(async () => (await chatOf(alex, chatId)).live?.queuedReason === "load", 10_000, "held for load");
			expect(await alex.json<{ started: boolean }>(`/v1/chats/${chatId}/start-now?confirmLoad=true`, { method: "POST" })).toEqual({ started: true });
			expect(lastAgent(await settled(alex, chatId))!.text).toBe("forced");
		} finally {
			runner.test.runner.load.force({ cpuPercent: 0, memPercent: 0 });
		}
	}, 60_000);

	test("a box paused under load restarts once load is back, and its chat says so both times", async () => {
		const chatId = await workspaceChat(alex);
		const boxes = runner.test.runner.boxes;
		boxes.pauseGraceMs = 0;
		try {
			runner.test.runner.load.force({ cpuPercent: 99, memPercent: 40 });
			await until(async () => (await chatOf(alex, chatId)).messages.some((m) => m.load?.state === "paused"), 10_000, "the paused line");
			expect((await chatOf(alex, chatId)).messages.find((m) => m.load?.state === "paused")!.text).toBe("The workspace was paused because the computer was overloaded. It will restart automatically.");
			runner.test.runner.load.force({ cpuPercent: 10, memPercent: 40 });
			await until(async () => (await chatOf(alex, chatId)).messages.some((m) => m.load?.state === "restarted"), 10_000, "the restarted line");
			expect((await chatOf(alex, chatId)).messages.at(-1)!.text).toBe("Workspace restarted.");
		} finally {
			boxes.pauseGraceMs = 60_000;
			runner.test.runner.load.force({ cpuPercent: 0, memPercent: 0 });
		}
	}, 60_000);
});

describe("AI usage limits and retry", () => {
	test("a usage limit holds the account's turns instead of failing them; other people's carry on; Resume runs them", async () => {
		const chatId = await workspaceChat(alex);
		const project = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "@@say project work", flow: "direct" } });
		// The project's first message is queued only once its setup is done: until then its chat reads as settled with
		// nothing in it, so wait for the answer itself (else the usage limit below holds it too, and it answers last).
		await until(async () => lastAgent(await chatOf(alex, project.chatId))?.text === "project work", 30_000, "the project's first turn");
		await settled(alex, project.chatId, 30_000);

		await say(alex, chatId, "@@usagelimitonce .limit-flag\n@@say made it");
		await until(async () => (await chatOf(alex, chatId)).messages.some((m) => m.usage?.held), 15_000, "the usage line");
		const held = await chatOf(alex, chatId);
		expect(held.status).toBe("idle");
		expect(held.messages.at(-1)!.text).toStartWith("Your AI usage limit was reached. This message is waiting and will start when usage is available again.");
		expect(held.queue).toEqual([expect.objectContaining({ held: true })]);
		expect(held.messages.some((m) => m.error)).toBe(false);

		// The same account's next message, in another chat, waits too, without reaching the runner.
		await say(alex, project.chatId, "@@say second chat");
		await until(async () => (await chatOf(alex, project.chatId)).queue.some((q) => q.held), 10_000, "held in the other chat");
		expect((await chatOf(alex, project.chatId)).status).toBe("idle");

		// Someone else's account is not limited.
		const hannahChat = await workspaceChat(hannah);
		await say(hannah, hannahChat, "@@say hannah works");
		expect(lastAgent(await settled(hannah, hannahChat))!.text).toBe("hannah works");

		const queue = await alex.json<RunnerQueue>(`/v1/orgs/${orgId}/runners/${runner.runnerId}/queue`);
		expect(queue.entries.filter((e) => e.state === "held").map((e) => e.chatId).sort()).toEqual([chatId, project.chatId].sort());

		expect(await alex.json<{ chats: number }>(`/v1/chats/${chatId}/resume-usage`, { method: "POST" })).toEqual({ chats: 2 });
		expect(lastAgent(await settled(alex, chatId))!.text).toBe("made it");
		expect(lastAgent(await settled(alex, project.chatId))!.text).toBe("second chat");
		expect((await chatOf(alex, chatId)).messages.find((m) => m.usage)!.usage).toEqual({ resetsAt: null, held: false });
	}, 120_000);

	test("with a reset time, held turns go back into the queue by themselves", async () => {
		const chatId = await workspaceChat(alex);
		await say(alex, chatId, "@@usagelimitonce .reset-flag 1\n@@say after the reset");
		await until(async () => (await chatOf(alex, chatId)).messages.some((m) => m.usage?.held), 15_000, "the usage line");
		expect((await chatOf(alex, chatId)).messages.find((m) => m.usage?.held)!.usage!.resetsAt).not.toBeNull();
		await until(async () => lastAgent(await chatOf(alex, chatId))?.text === "after the reset", 20_000, "resumed at the reset time");
	}, 60_000);

	test("a failed chat is retried with one click; Retry all failed queues every failed chat", async () => {
		const chatId = await workspaceChat(alex);
		await say(alex, chatId, "@@failonce .fail-flag The build broke.\n@@say fixed");
		const failed = await settled(alex, chatId);
		expect(failed.status).toBe("error");
		expect((await alex.json<RunnerQueue>(`/v1/workspaces/${wsId}/runner-queue`)).entries).toContainEqual(expect.objectContaining({ chatId, state: "failed", error: "The build broke." }));
		await alex.json(`/v1/chats/${chatId}/retry`, { method: "POST" });
		const retried = await settled(alex, chatId);
		expect(retried.status).toBe("idle");
		expect(lastAgent(retried)!.text).toBe("fixed");
		// The same message went again.
		expect(retried.messages.filter((m) => m.role === "user" && m.text.includes(".fail-flag"))).toHaveLength(2);

		// Two people's chats fail; one call queues both, each on its owner's account.
		const hannahChat = await workspaceChat(hannah);
		await say(alex, chatId, "@@failonce .fail-a A failed.\n@@say a again");
		await say(hannah, hannahChat, "@@failonce .fail-b B failed.\n@@say b again");
		await until(async () => (await chatOf(alex, chatId)).status === "error" && (await chatOf(hannah, hannahChat)).status === "error", 20_000, "both failed");
		expect(await alex.json<unknown>(`/v1/orgs/${orgId}/runners/${runner.runnerId}/retry-failed`, { json: {} })).toEqual({ chats: 2, projects: 0 });
		expect(lastAgent(await settled(alex, chatId))!.text).toBe("a again");
		expect(lastAgent(await settled(hannah, hannahChat))!.text).toBe("b again");
	}, 120_000);
});

describe("hundreds of projects", () => {
	const PROJECTS = Number(process.env.LOAD_TEST_PROJECTS ?? 200);

	test(`${PROJECTS} projects started at once run a few at a time, none is lost, and the API stays responsive`, async () => {
		const limit = 4;
		await alex.json(`/v1/orgs/${orgId}/runners/${runner.runnerId}`, { method: "PATCH", json: { agentConcurrency: limit } });
		const turns = runner.test.runner.turns;
		let maxRunning = 0;
		let maxQueued = 0;
		const watch = setInterval(() => {
			maxRunning = Math.max(maxRunning, turns.runningCount);
			maxQueued = Math.max(maxQueued, turns.queueLength);
		}, 5);
		// A box starts only when a turn leaves the queue: never more being started than turns allowed to run.
		const boxes = runner.test.runner.boxes;
		const ensure = boxes.ensure.bind(boxes);
		let ensuring = 0;
		let maxEnsuring = 0;
		boxes.ensure = async (spec, restart) => {
			maxEnsuring = Math.max(maxEnsuring, ++ensuring);
			try {
				return await ensure(spec, restart);
			} finally {
				ensuring--;
			}
		};
		const latencies: number[] = [];
		let probing = true;
		const probe = (async () => {
			while (probing) {
				const t0 = performance.now();
				await alex.json(`/v1/workspaces/${wsId}`);
				latencies.push(performance.now() - t0);
				await new Promise((r) => setTimeout(r, 100));
			}
		})();
		try {
			const made: Container[] = [];
			for (let i = 0; i < PROJECTS; i += 20) {
				made.push(...(await Promise.all(Array.from({ length: Math.min(20, PROJECTS - i) }, (_, j) => alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title: `Load ${i + j + 1}`, instructions: `@@say project ${i + j + 1} done`, flow: "direct" } })))));
			}
			await until(
				async () => (await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers.filter((c) => made.some((m) => m.id === c.id) && c.status === "done").length === PROJECTS,
				600_000,
				"every project done",
			);
			for (const c of made.slice(0, 5)) expect(lastAgent(await chatOf(alex, c.chatId))!.text).toMatch(/^project \d+ done$/);
		} finally {
			probing = false;
			await probe;
			clearInterval(watch);
			boxes.ensure = ensure;
		}
		expect(maxRunning).toBeLessThanOrEqual(limit);
		// They really did wait: far more were queued than could run.
		expect(maxQueued).toBeGreaterThan(limit);
		expect(maxEnsuring).toBeLessThanOrEqual(limit + 1);
		latencies.sort((a, b) => a - b);
		const p95 = latencies[Math.floor(latencies.length * 0.95)]!;
		console.log(JSON.stringify({ tag: "load_test", projects: PROJECTS, maxRunning, maxQueued, maxEnsuring, probes: latencies.length, p50: Math.round(latencies[Math.floor(latencies.length / 2)]!), p95: Math.round(p95), max: Math.round(latencies.at(-1)!) }));
		// The API, the runner and every agent share one process here: these bounds catch a stall, not a few hundred ms.
		expect(p95).toBeLessThan(2_000);
		expect(latencies.at(-1)!).toBeLessThan(5_000);
	}, 900_000);
});
