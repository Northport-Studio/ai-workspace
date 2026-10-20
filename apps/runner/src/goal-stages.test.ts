import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import type { AgentAccount, AgentLoginState, Container, Goal } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * A goal's stages end to end, with a stand-in GitHub and the scripted agent: a stage is an ordinary project under Work
 * (direct flow, its spec the stage's criteria) on the goal's repository; once its pull request is merged the stage is
 * done and its merged commit is tagged `stage-1` on GitHub. "Run this stage" makes a project on the checkpoint.
 * Pausing the goal stops the stage being built after its next progress step and keeps it paused there; resuming starts
 * its project again. Rolling back marks the later stages rolled back without touching main.
 */
let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let atlasId: string;
let runner: { runnerId: string; test: TestRunner };
let made: Goal;

const goal = () => alex.json<Goal>(`/v1/goals/${made.id}`);
const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const row = () => stack.api.deps.chats.goals.row(made.id);
const goals = () => stack.api.deps.chats.goals;

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1", GOAL_DRIVER: "on" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Hearth", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");

	made = await alex.json<Goal>(`/v1/workspaces/${wsId}/goals`, { json: { statement: "Build my own Discord for my gaming group.", repos: [{ repoId: atlasId }] } });
	await until(async () => (await goal()).stages.length === 2, 60_000, "the first plan");
	await until(async () => (await alex.json<{ status: string }>(`/v1/chats/${made.chatId}`)).status !== "running", 60_000, "the first turn");
	// The plan these tests build: stage 2's criteria take a few seconds each, so it can be paused between them.
	await goals().setPlan(await row(), { stages: [{ title: "Foundation", criteria: ["Sign in with email links"] }, { title: "Text chat", criteria: ["Message list (takes 4 s)", "Threads beside a channel (takes 4 s)", "Unread counts (takes 4 s)"] }] });
}, 180_000);

afterAll(async () => {
	gh?.stop();
	await stack?.stop();
});

describe("a goal's stages", () => {
	test("a stage is a project under Work; merged, it is done and tagged stage-1 on GitHub; Run this stage makes a project on the tag", async () => {
		const started = await goals().stages.start(await row(), 1, alex.id);
		let stage = (await goal()).stages[0]!;
		expect(stage).toMatchObject({ state: "building", containerSlug: started.project, containerTitle: "Stage 1: Foundation" });
		const ctr = await container(stage.containerId!);
		expect(ctr.flow).toBe("direct");
		expect((await alex.json<{ containers: { id: string }[] }>(`/v1/workspaces/${wsId}/containers`)).containers.some((c) => c.id === ctr.id)).toBe(true);
		expect((await goal()).phase).toBe("build");

		await until(async () => (await container(ctr.id)).status === "done", 90_000, "stage 1 to be done");
		await alex.json(`/v1/containers/${ctr.id}/push`, { json: {} });
		await alex.json(`/v1/containers/${ctr.id}/prs`, { json: {} });
		await alex.json(`/v1/containers/${ctr.id}/merge`, { json: { method: "merge" } });
		await until(async () => (await goal()).stages[0]!.state === "done", 30_000, "the stage's checkpoint");
		stage = (await goal()).stages[0]!;
		expect(stage.tag).toBe("stage-1");
		expect(stage.commit).toMatch(/^[0-9a-f]{40}$/);
		// The tag is on GitHub, on the commit the pull request merged as.
		const repoDir = (gh as unknown as { repos?: Map<string, { dir: string }> }).repos?.get("northport/atlas")?.dir;
		const pull = gh.pulls.find((p) => p.repo === "northport/atlas")!;
		expect(pull.state).toBe("closed");
		if (repoDir) expect(execFileSync("git", ["-C", repoDir, "rev-parse", "refs/tags/stage-1"]).toString().trim()).toBe(stage.commit!);
		expect(gh.requests.some((r) => r.method === "POST" && r.path === "/repos/northport/atlas/git/refs")).toBe(true);

		// Run this stage: a project on the checkpoint, not started.
		const run = await alex.json<{ containerId: string; slug: string }>(`/v1/goals/${made.id}/stages/1/run`, { json: {} });
		const ran = await container(run.containerId);
		expect(ran.title).toBe("Run stage 1: Foundation");
	}, 240_000);

	test("pausing stops the stage being built after its next step and keeps its project; resuming starts it again", async () => {
		await goals().stages.start(await row(), 2, alex.id);
		const ctrId = (await goal()).stages[1]!.containerId!;
		await until(async () => (await container(ctrId)).agentState === "running", 60_000, "stage 2 to work");
		await until(async () => ((await goal()).stages[1]!.stepsDone ?? 0) >= 1, 60_000, "a first step");
		const paused = await alex.json<Goal>(`/v1/goals/${made.id}/pause`, { json: {} });
		expect(paused.state).toBe("paused");
		const atPause = paused.stages[1]!;
		expect(atPause.state).toBe("paused");
		// It stops once one more step is done, within the poll, and not before.
		await until(async () => (await container(ctrId)).agentState !== "running", 45_000, "the stage's turn to stop");
		const stopped = (await goal()).stages[1]!;
		expect(stopped.state).toBe("paused");
		expect(stopped.pausedAtStep).toBeGreaterThan(atPause.pausedAtStep ?? 0);
		expect((await container(ctrId)).closedAt ?? null).toBeNull();

		const resumed = await alex.json<Goal>(`/v1/goals/${made.id}/resume`, { json: {} });
		expect(resumed.state).toBe("running");
		expect(resumed.stages[1]!.state).toBe("building");
		await until(async () => (await container(ctrId)).agentState === "running", 30_000, "stage 2 to work again");
	}, 240_000);

	test("rolling back to stage 1 marks the later stages rolled back and keeps their projects", async () => {
		const before = (await goal()).stages[1]!.containerId;
		const rolled = await alex.json<Goal>(`/v1/goals/${made.id}/stages/1/rollback`, { json: {} });
		const stage2 = rolled.stages.find((s) => s.index === 2)!;
		expect(stage2.state).toBe("rolled-back");
		expect(stage2.containerId).toBe(before);
		expect(rolled.stages.find((s) => s.index === 1)!.state).toBe("done");
	}, 60_000);
});
