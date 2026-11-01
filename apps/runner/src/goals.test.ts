import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docFilePrefix, docIds, pageFragment } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { AgentAccount, AgentLoginState, Chat, Container, Goal, GoalBoard } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * A goal end to end without a browser: setting one makes goal.md and the goal's chat; the scripted agent (prompt mode
 * `goal`) writes its first decisions into goal.md's file, adds two projects through the real `yard goal project add` and
 * asks one question with a recommendation. The projects are plans to approve on the board; approved, one runs and is
 * stopped by Not now. Asked for a section, the agent adds one and records it, and a note about threads adds a project.
 * Pausing and resuming keep the goal.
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
const board = (id = made.id) => alex.json<GoalBoard>(`/v1/goals/${id}/board`);
const projectTitles = (b: GoalBoard) => Object.values(b.columns).flat().flatMap((c) => (c.kind === "project" ? [c.title] : []));
const idle = async () => until(async () => (await alex.json<Chat>(`/v1/chats/${made.chatId}`)).status !== "running", 60_000, "the goal's turn to end");

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Hearth", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

describe("goals", () => {
	test("setting a goal: goal.md gets its first decisions, yard goal project add makes two plans to approve, and one question comes with a recommendation", async () => {
		made = await alex.json<Goal>(`/v1/workspaces/${wsId}/goals`, { json: { statement: "Build my own Discord: servers, text channels and voice rooms for my gaming group." } });
		expect(made).toMatchObject({ title: "Build my own Discord", slug: "build-my-own-discord", reviewCap: 8, concurrency: 3, boardDocOn: false, stages: [] });
		await until(async () => projectTitles(await board()).length === 2, 60_000, "the projects");
		await idle();
		const file = join(home(), "docs", `${docFilePrefix(made.docId!)}-build-my-own-discord-goal.md`);
		expect(readFileSync(file, "utf8")).toContain("Messages | About 20,000 a day | assumed | From 40 active people");
		await until(async () => (await page()).includes("Users, year one | Under 1,000, 50 at once | you |"), 20_000, "the decisions in goal.md's page");
		const now = await goal();
		expect(now.decisions).toMatchObject({ total: 4, decided: 2, open: 1, limits: 1 });
		expect(now.state).toBe("waiting");
		expect(now.needsYou).toBe(true);
		expect(now.openQuestion).toBe("Should it be ready for 100k users without a rewrite?");
		const chat = await alex.json<Chat>(`/v1/chats/${made.chatId}`);
		const asked = chat.messages.filter((m) => m.role === "agent").at(-1)!.questions![0]!;
		expect(asked).toMatchObject({ recommended: "Yes, but only plan for it", area: "Scale", progress: "Question 1 of 3 in Scale" });
		expect(asked.links?.[0]?.url).toStartWith("https://discord.com/blog/");
		// Each is a draft set up with its plan as the spec, waiting for a person.
		await until(async () => (await board()).columns.forYou.filter((c) => c.kind === "project" && c.reason === "plan").length === 2, 60_000, "two plans to approve");
		await until(async () => (await board()).columns.forYou.filter((c) => c.kind === "project" && c.status === "draft").length === 2, 60_000, "both set up");
		const cards = (await board()).columns.forYou.flatMap((c) => (c.kind === "project" ? [c] : []));
		expect(cards.map((c) => [c.title, c.position, c.status, c.research])).toEqual([["Foundation", 0, "draft", true], ["Text chat", 1, "draft", true]]);
		expect((await board()).reviewCount).toBe(3);
		for (const c of cards) expect((await alex.json<Container>(`/v1/containers/${c.id}`)).agentState).toBe("idle");
	}, 120_000);

	test("Approve plan starts the project as the caller; Not now stops it and returns it to Next up", async () => {
		const card = (await board()).columns.forYou.find((c) => c.kind === "project" && c.title === "Foundation")!;
		const approved = await alex.json<GoalBoard>(`/v1/goals/${made.id}/projects/${card.id}/approve`, { json: {} });
		expect(approved.columns.working.map((c) => c.id)).toEqual([card.id]);
		expect(approved.running).toBe(1);
		expect(approved.columns.working[0]).toMatchObject({ approvedBy: { id: alex.id }, reason: null });
		const back = await alex.json<GoalBoard>(`/v1/goals/${made.id}/projects/${card.id}/not-now`, { json: {} });
		expect(back.columns.nextUp.find((c) => c.id === card.id)).toMatchObject({ deferred: true, approvedBy: null });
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

	test("a note about threads adds a project", async () => {
		await alex.json(`/v1/chats/${made.chatId}/messages`, { json: { text: "Threads like Slack's are a must." } });
		await until(async () => projectTitles(await board()).includes("Threads"), 60_000, "the new project");
		await idle();
		expect((await alex.json<Chat>(`/v1/chats/${made.chatId}`)).messages.filter((m) => m.role === "agent").at(-1)!.text).toContain("That changes what comes next");
	}, 120_000);

	test("on autopilot the first turn asks nothing, and the driver starts its projects by itself up to the goal's concurrency", async () => {
		const auto = await alex.json<Goal>(`/v1/workspaces/${wsId}/goals`, { json: { statement: "Build a status page for our three services.", autonomy: "autopilot" } });
		await alex.json(`/v1/goals/${auto.id}`, { method: "PATCH", json: { concurrency: 1 } });
		await until(async () => (await alex.json<Chat>(`/v1/chats/${auto.chatId}`)).status !== "running", 60_000, "the first turn to end");
		await until(async () => projectTitles(await board(auto.id)).length === 2, 60_000, "the projects");
		const after = await alex.json<Goal>(`/v1/goals/${auto.id}`);
		expect(after.openQuestion).toBeNull();
		expect(after.iteration).toMatchObject({ index: 1, reason: "first", outcome: "progress" });
		await until(async () => (await board(auto.id)).columns.nextUp.filter((c) => c.kind === "project" && c.status === "draft").length === 2, 60_000, "both drafts set up");
		await stack.api.deps.chats.goals.driver.advance(auto.id);
		const started = await board(auto.id);
		expect(started.running).toBe(1);
		expect(started.columns.working.flatMap((c) => (c.kind === "project" ? [c.title] : []))).toEqual(["Foundation"]);
		await alex.json(`/v1/goals/${auto.id}/close`, { json: {} });
	}, 120_000);

	test("pausing and resuming keep the goal", async () => {
		expect((await alex.json<Goal>(`/v1/goals/${made.id}/pause`, { json: {} })).state).toBe("paused");
		expect((await alex.json<Goal>(`/v1/goals/${made.id}/resume`, { json: {} })).state).toBe("running");
	}, 30_000);
});
