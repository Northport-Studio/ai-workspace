import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docFilePrefix, docIds, pageFragment } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { Chat, Goal } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * A goal end to end without a browser: setting one makes goal.md on the board and the goal's chat; the scripted agent
 * (prompt mode `goal`) writes its first decisions into goal.md's file, sends a plan through `yard goal plan` and asks
 * one question with a recommendation. Asked for a section, it adds one and records it (`yard goal section`), and a
 * note about threads changes the plan, shown under its message. Pausing and resuming keep the goal.
 */
let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
let made: Goal;

const rooms = () => stack.api.deps.rooms;
const home = () => runner.test.runner.account(wsId).home;
const page = () => rooms().read(docIds.workspace(wsId), runner.runnerId, (doc) => fragmentToMarkdown(pageFragment(doc, made.docId!)));
const goal = () => alex.json<Goal>(`/v1/goals/${made.id}`);
const idle = async () => until(async () => (await alex.json<Chat>(`/v1/chats/${made.chatId}`)).status !== "running", 60_000, "the goal's turn to end");

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Hearth", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

describe("goals", () => {
	test("setting a goal: goal.md gets its first decisions, a plan is sent, and one question comes with a recommendation", async () => {
		made = await alex.json<Goal>(`/v1/workspaces/${wsId}/goals`, { json: { statement: "Build my own Discord: servers, text channels and voice rooms for my gaming group." } });
		expect(made).toMatchObject({ title: "Build my own Discord", slug: "build-my-own-discord", phase: "decisions" });
		await until(async () => (await goal()).stages.length === 2, 60_000, "the plan");
		await idle();
		const file = join(home(), "docs", `${docFilePrefix(made.docId!)}-build-my-own-discord-goal.md`);
		expect(readFileSync(file, "utf8")).toContain("Messages | About 20,000 a day | assumed | From 40 active people");
		await until(async () => (await page()).includes("Users, year one | Under 1,000, 50 at once | you |"), 20_000, "the decisions in goal.md's page");
		const now = await goal();
		expect(now.decisions).toMatchObject({ total: 4, decided: 2, open: 1, limits: 1 });
		expect(now.stages.map((s) => s.title)).toEqual(["Foundation", "Text chat"]);
		expect(now.state).toBe("waiting");
		expect(now.needsYou).toBe(true);
		expect(now.openQuestion).toBe("Should it be ready for 100k users without a rewrite?");
		const chat = await alex.json<Chat>(`/v1/chats/${made.chatId}`);
		const asked = chat.messages.filter((m) => m.role === "agent").at(-1)!.questions![0]!;
		expect(asked).toMatchObject({ recommended: "Yes, but only plan for it", area: "Scale", progress: "Question 1 of 3 in Scale" });
		expect(asked.links?.[0]?.url).toStartWith("https://discord.com/blog/");
	}, 120_000);

	test("a section asked for in the chat is added to goal.md and marked as the agent's", async () => {
		await alex.json(`/v1/chats/${made.chatId}/messages`, { json: { text: "Add a section for moderation: roles, bans, reports." } });
		await until(async () => (await goal()).changes.some((c) => c.kind === "section"), 60_000, "the section recorded");
		await idle();
		await until(async () => (await page()).includes("## Moderation"), 20_000, "the section in goal.md");
		const change = (await goal()).changes.find((c) => c.kind === "section")!;
		expect(change).toMatchObject({ heading: "Moderation", undoneAt: null });
		expect(change.chatMessageId).toStartWith("msg_");
	}, 120_000);

	test("a note about threads changes the plan, shown under the agent's message with its diff", async () => {
		await alex.json(`/v1/chats/${made.chatId}/messages`, { json: { text: "Threads like Slack's are a must." } });
		await until(async () => (await goal()).stages[1]?.criteria.some((c) => c.text === "Threads beside a channel") ?? false, 60_000, "the plan change");
		await idle();
		const change = (await goal()).changes.find((c) => c.kind === "plan" && c.summary === "Threads like Slack's are a must")!;
		expect(change.diff).toEqual([{ op: "+", text: "Stage 2: Text chat: Threads beside a channel" }]);
		expect(change.chatMessageId).toStartWith("msg_");
		expect((await goal()).stages[1]!.criteria.find((c) => c.text === "Threads beside a channel")?.addedAt).toBeTruthy();
	}, 120_000);

	test("on autopilot the first turn asks nothing, and a wake of the goal driver is an iteration its agent reads with yard goal iteration", async () => {
		const auto = await alex.json<Goal>(`/v1/workspaces/${wsId}/goals`, { json: { statement: "Build a status page for our three services.", autonomy: "autopilot" } });
		const autoGoal = () => alex.json<Goal>(`/v1/goals/${auto.id}`);
		await until(async () => (await autoGoal()).stages.length === 2, 60_000, "the plan");
		await until(async () => (await alex.json<Chat>(`/v1/chats/${auto.chatId}`)).status !== "running", 60_000, "the first turn to end");
		const after = await autoGoal();
		expect(after.openQuestion).toBeNull();
		expect(after.iteration).toMatchObject({ index: 1, reason: "first", outcome: "progress" });
		// No repository pinned: the driver wakes the agent to ask for one.
		await stack.api.deps.chats.goals.driver.advance(auto.id);
		await until(async () => (await autoGoal()).iterations.some((i) => i.index === 2 && !i.running), 60_000, "the woken turn");
		const chat = await alex.json<Chat>(`/v1/chats/${auto.chatId}`);
		expect(chat.messages.some((m) => m.role === "system" && m.text === "Goal driver · iteration 2: Ask which repository it builds in")).toBe(true);
		expect(chat.messages.filter((m) => m.role === "agent").at(-1)!.text).toBe("Carried the goal on. Iteration 2 · continue · running: Ask which repository it builds in");
		await alex.json(`/v1/goals/${auto.id}/close`, { json: {} });
	}, 120_000);

	test("pausing and resuming keep the goal", async () => {
		expect((await alex.json<Goal>(`/v1/goals/${made.id}/pause`, { json: {} })).state).toBe("paused");
		expect((await alex.json<Goal>(`/v1/goals/${made.id}/resume`, { json: {} })).state).toBe("running");
	}, 30_000);
});
