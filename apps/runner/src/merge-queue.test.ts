/**
 * The merge queue with a real API, a real runner, the stand-in GitHub and the scripted agent: Done projects are
 * merged one at a time in queue order, pushed and given pull requests first, their conflicts with the base resolved
 * by their agent; a project that cannot be merged fails without holding up the next one; the workspace's "wait for
 * CI checks" setting; merging by hand while the queue runs; pausing and resuming it; and restarts of the API and of
 * the runner in the middle.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, Container, MergeQueue } from "@yard/shared/contract";

type Enqueued = { queue: MergeQueue; skipped: { containerId: string; reason: string }[] };
import { HubSocket, type HubEvent } from "@yard/shared/realtime";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let viewer: Person;
let wsId: string;
let atlasId: string;
let runner: Awaited<ReturnType<TestStack["startRunner"]>>;
/** Runners started again on the first one's data directory (a restart), stopped at the end. */
const restarted: TestRunner[] = [];
const events: HubEvent[] = [];
let socket: HubSocket;

const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const queue = () => alex.json<MergeQueue>(`/v1/workspaces/${wsId}/merge-queue`);
const itemOf = async (id: string) => (await queue()).items.find((i) => i.containerId === id);
const enqueue = (ids: string[], extra: Record<string, unknown> = {}) => alex.request(`/v1/workspaces/${wsId}/merge-queue`, { json: { containerIds: ids, ...extra } });
const chatLines = async (c: Container) => (await alex.json<Chat>(`/v1/chats/${c.chatId}`)).messages.map((m) => m.text);
const state = async (id: string) => (await itemOf(id))?.state;
const pause = (who: Person, on: boolean) => who.request(`/v1/workspaces/${wsId}/merge-queue/${on ? "pause" : "resume"}`, { method: "POST", json: {} });
const chatIdle = async (c: Container) => {
	const chat = await alex.json<Chat>(`/v1/chats/${c.chatId}`);
	return chat.status !== "running" && chat.queue.length === 0 && !chat.live;
};

/** Two Done projects on the same line of the same file: once the first merged, the second conflicts with the base. */
async function conflicting(name: string): Promise<[Container, Container]> {
	const first = await project(`${name} one`, `${name}.md`, `- ${name} from the first`);
	const second = await project(`${name} two`, `${name}.md`, `- ${name} from the second`);
	return [first, second];
}

/** A Done project whose agent wrote one file in atlas and committed it; nothing pushed, no pull request. */
async function project(title: string, file: string, line: string): Promise<Container> {
	const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
		json: { title, instructions: `${title}\n@@write atlas/${file}\n${line}\n@@end\n@@run cd atlas && git add -A && git commit -q -m '${title}'`, flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] },
	});
	await until(async () => (await container(made.id)).status === "done", 40_000, `${title} to be done`);
	return container(made.id);
}

/** Pushes a project and opens its pull request, as someone would by hand. */
async function withPr(c: Container): Promise<Container> {
	await alex.json(`/v1/containers/${c.id}/push`, { method: "POST" });
	return alex.json<Container>(`/v1/containers/${c.id}/prs`, { json: {} });
}

/** Pushes a project, opens its pull request and merges it by hand. */
async function mergeByHand(c: Container, method = "merge"): Promise<Container> {
	await withPr(c);
	return alex.json<Container>(`/v1/containers/${c.id}/merge`, { json: { method } });
}

/** Two conflicting projects: the first merged by hand, the second cut off in the middle of merging the moved base. */
async function halfMerged(name: string): Promise<Container> {
	const [a, b] = await conflicting(name);
	await mergeByHand(a);
	// What a merge cut off in the middle leaves: MERGE_HEAD and conflict markers in the tree.
	await alex.json(`/v1/chats/${b.chatId}/messages`, { json: { text: "@@run cd atlas && git fetch -q origin && (git merge origin/main || true)" } });
	await until(() => chatIdle(b), 30_000, "the half merge");
	await until(async () => (await container(b.id)).repos[0]!.operation === "merge", 10_000, "the merge to show as half done");
	return b;
}

/** The workspace's "wait for CI checks" setting. */
const waitForChecks = (on: boolean) => alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { mergeQueueWaitForChecks: on } });
const isResolveRequest = (t: string) => t.startsWith("Resolve the merge conflicts between") && t.includes("started by Yard's merge queue");

/** Alex's GitHub token: every call the queue makes for Alex comes with it. */
const TOKEN = "ghp_alexkim-personal-token";
/** The REST requests made with Alex's token since `from` (an index into the fake's log). */
const calls = (from: number) => gh.requests.slice(from).filter((r) => r.token === TOKEN);
const pullReads = (from: number) => calls(from).filter((r) => r.method === "GET" && /\/pulls\/\d+$/.test(r.path));
/** Delivers a GitHub webhook to the API's handlers, as `/v1/github/webhook` does once the signature checks out. */
const webhook = async (event: string, payload: Record<string, unknown>) => {
	for (const hook of stack.api.deps.githubWebhook) await hook(event, { repository: { full_name: "northport/atlas" }, ...payload });
};

/** The queue's conflict turns run this script instead (the scripted agent then fails them). */
let sabotage: string | null = null;
/** Shortens the queue's waits and puts in the sabotage hook; again after each API restart. */
let shorten: () => void;

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });

	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	viewer = await stack.signUp("val@northport.dev", "Val");
	await viewer.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Atlas", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	await alex.json(`/v1/workspaces/${wsId}/share/members/${viewer.id}`, { method: "PUT", json: { role: "viewer" } });

	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");

	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");

	shorten = () => {
		stack.api.deps.mergeQueue.backoffMs = [100, 200, 400];
		stack.api.deps.mergeQueue.limitJitterMs = 200;
		stack.api.deps.mergeQueue.webhookDelayMs = 300;
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			const p = params as { prompt?: string };
			if (method === "agent.turn" && sabotage && p.prompt?.includes("started by Yard's merge queue")) p.prompt = p.prompt.replace(/<message>[\s\S]*?<\/message>/, `<message>\n${sabotage}\n</message>`);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
	};
	shorten();

	socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: viewer.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	let ready = false;
	socket.subscribe(`ws:${wsId}`, (e) => events.push(e), { onReady: () => (ready = true) });
	await until(() => ready, 5000, "subscribed");
}, 120_000);
afterAll(async () => {
	for (const r of restarted) await r.stop();
	socket?.stop();
	gh?.stop();
	await stack?.stop();
});

describe("the merge queue", () => {
	test("projects merge one at a time in queue order; unpushed work is pushed and gets pull requests; a conflict goes to the agent", async () => {
		const a = await project("Header copy", "notes.md", "- from the header project");
		const b = await project("Footer copy", "notes.md", "- from the footer project");
		expect(a.repos[0]).toMatchObject({ pushed: false, pr: null });

		// Only editors queue, and only projects of this workspace.
		expect((await viewer.request(`/v1/workspaces/${wsId}/merge-queue`, { json: { containerIds: [a.id] } })).status).toBe(403);
		expect((await enqueue([a.id, "ctr_nope"])).status).toBe(404);
		expect(await itemOf(a.id)).toBeUndefined();

		events.length = 0;
		const merges = gh.merges.length;
		expect((await enqueue([a.id])).status).toBe(200);
		// Queued while the queue runs: at the end.
		const second = (await (await enqueue([b.id])).json()) as Enqueued;
		expect(second.skipped).toEqual([]);
		expect((await queue()).items.filter((i) => i.state !== "merged").map((i) => i.containerId)).toEqual([a.id, b.id]);
		expect((await container(b.id)).mergeQueue).toMatchObject({ position: 2 });
		// Queued twice is skipped, with the reason.
		expect(((await (await enqueue([b.id])).json()) as Enqueued).skipped).toEqual([{ containerId: b.id, reason: "It is already queued." }]);

		await until(async () => (await state(b.id)) === "merged", 90_000, "both merged");
		expect(await state(a.id)).toBe("merged");
		const [first, then] = gh.merges.slice(merges);
		expect(first).toBe(gh.pulls.find((p) => p.head === `${a.slug}`)!.number);
		expect(then).toBe(gh.pulls.find((p) => p.head === `${b.slug}`)!.number);
		expect((await itemOf(b.id))!.attempts).toBe(1);

		// The footer project conflicted with what the header project merged: its agent kept both.
		const main = await gh.git("northport/atlas", "show", "main:notes.md");
		expect(main).toContain("- from the header project");
		expect(main).toContain("- from the footer project");

		// Closed after merging (the default), and every step said in the chat.
		await until(async () => !!(await container(b.id)).closedAt, 30_000, "closed after merging");
		const after = await container(b.id);
		expect(after.mergeQueue).toBeNull();
		expect((await container(a.id)).closedAt).not.toBeNull();
		const lines = await chatLines(after);
		expect(lines).toContain("Alex K queued this project for merge.");
		expect(lines.some((t) => t.startsWith("Merge queue: resolving conflicts in atlas (attempt 1 of 2)"))).toBe(true);
		expect(lines.some(isResolveRequest)).toBe(true);
		expect(lines).toContain("Merged by the merge queue.");
		// Everyone in the workspace heard about it as it happened.
		expect(events.some((e) => e.name === "container.status" && (e.payload as { containerId: string }).containerId === b.id)).toBe(true);
		// "Wait for CI checks" is off: the checks were never read.
		expect(gh.checkReads).toBe(0);
	}, 240_000);

	test("GitHub says it conflicts but the base merges cleanly: pushed and merged without the agent", async () => {
		const e = await project("Empty state", "empty.md", "- empty state");
		// The base moves on after the project branched off (another project merged by hand).
		await mergeByHand(await project("Loading state", "loading.md", "- loading state"));
		// Pushed and with a pull request already, opened by hand; GitHub calls it conflicting until it is pushed again.
		const opened = await withPr(e);
		gh.conflictUntilPush.set(opened.repos[0]!.pr!.number, null);
		await enqueue([e.id]);
		await until(async () => (await state(e.id)) === "merged", 60_000, "merged");
		expect((await itemOf(e.id))!.attempts).toBe(0);
		const lines = await chatLines(e);
		// The conflict is said once, by the pull request's own line: the queue does not say it again.
		expect(lines.filter((t) => /^PR #\d+ in atlas has conflicts with main$/.test(t)).length).toBe(1);
		expect(lines.some((t) => t.startsWith("Merge queue: atlas conflicts with the base."))).toBe(false);
		expect(lines.some((t) => t.startsWith("Merge queue: resolving conflicts"))).toBe(false);
	}, 120_000);

	test("conflicts the agent cannot resolve fail the project after 2 attempts, the next one goes on, and Retry puts it back at the end", async () => {
		// The menu project merges first; the sidebar project, on the same file, then conflicts with it.
		const m = await project("Menu copy", "notes.md", "- from the menu project");
		const c = await project("Sidebar copy", "notes.md", "- from the sidebar project");
		const d = await project("Icons", "icons.md", "- icons");
		sabotage = "@@fail I could not tell which side to keep.";
		const res = await enqueue([m.id, c.id, d.id], { closeAfter: false, method: "merge" });
		expect(res.status).toBe(200);

		await until(async () => (await state(d.id)) === "merged", 90_000, "the project after the failed one merged");
		expect(await state(m.id)).toBe("merged");
		const failed = (await itemOf(c.id))!;
		expect(failed).toMatchObject({ state: "failed", attempts: 2, position: null });
		expect(failed.error).toBe("Conflicts in atlas (notes.md) could not be resolved after 2 attempts: I could not tell which side to keep. Resolve them in the project, then Retry.");
		expect((await container(c.id)).mergeQueue).toMatchObject({ state: "failed" });
		expect((await chatLines(c)).some((t) => t.startsWith("Merge queue: Conflicts in atlas (notes.md) could not be resolved"))).toBe(true);

		// "Close projects after merging" off: merged, and still open as Done.
		const icons = await container(d.id);
		expect(icons).toMatchObject({ status: "done", closedAt: null });
		expect(icons.repos[0]!.pr).toMatchObject({ state: "merged" });

		// Retry: back at the end, attempts counted afresh, and this time the agent resolves it.
		sabotage = null;
		expect((await viewer.request(`/v1/workspaces/${wsId}/merge-queue/${c.id}/retry`, { method: "POST", json: {} })).status).toBe(403);
		expect((await alex.request(`/v1/workspaces/${wsId}/merge-queue/${c.id}/retry`, { method: "POST", json: {} })).status).toBe(200);
		await until(async () => (await state(c.id)) === "merged", 90_000, "the retried project merged");
		expect((await container(c.id)).closedAt).toBeNull();
		expect(await gh.git("northport/atlas", "show", "main:notes.md")).toContain("- from the sidebar project");
	}, 240_000);

	test("with the CI setting on, the queue waits for checks; a failing check fails the item; by hand, removed, stopped, timed out", async () => {
		// Off for every workspace until someone turns it on; only those who change the automations may.
		expect(await alex.json<{ mergeQueueWaitForChecks: boolean }>(`/v1/workspaces/${wsId}`)).toMatchObject({ mergeQueueWaitForChecks: false });
		expect((await viewer.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { mergeQueueWaitForChecks: true } })).status).toBe(403);
		expect(await waitForChecks(true)).toMatchObject({ mergeQueueWaitForChecks: true });
		expect((await queue()).waitForChecks).toBe(true);

		const e = await project("Search box", "search.md", "- search");
		const f = await project("Filters", "filters.md", "- filters");
		const g = await project("Sorting", "sorting.md", "- sorting");
		gh.checks.set("*", { runs: [{ name: "build", status: "in_progress", conclusion: null }], statuses: [] });
		await enqueue([e.id, f.id, g.id]);
		await until(async () => (await state(e.id)) === "checks", 60_000, "waiting for CI");
		expect((await container(f.id)).mergeQueue).toMatchObject({ state: "queued", position: 2 });

		// Removed while it waits its turn; stopping a queued project's agent takes it out too.
		expect((await viewer.request(`/v1/workspaces/${wsId}/merge-queue/${f.id}`, { method: "DELETE" })).status).toBe(403);
		expect((await alex.request(`/v1/workspaces/${wsId}/merge-queue/${f.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await container(f.id)).mergeQueue).toBeNull();
		await alex.json(`/v1/containers/${g.id}/stop`, { method: "POST" });
		expect((await container(g.id)).mergeQueue).toBeNull();
		expect((await chatLines(g)).some((t) => t.includes("the agent was stopped, so the project left the queue"))).toBe(true);
		// Deleting a queued project takes it out too.
		await enqueue([g.id]);
		await alex.json(`/v1/containers/${g.id}?force=true`, { method: "DELETE" });
		expect(await state(g.id)).toBe("removed");

		// Another project is merged by hand meanwhile: nothing stops it, and the queue goes on from the moved base.
		const other = await project("Breadcrumbs", "breadcrumbs.md", "- breadcrumbs");
		expect((await mergeByHand(other, "squash")).repos[0]!.pr).toMatchObject({ state: "merged" });

		// A check fails: the item fails with the names of the failing checks.
		gh.checks.set("*", { runs: [{ name: "build", status: "completed", conclusion: "failure" }, { name: "unit", status: "completed", conclusion: "success" }], statuses: [{ context: "lint", state: "error" }] });
		await until(async () => (await state(e.id)) === "failed", 30_000, "CI to fail the item");
		expect((await itemOf(e.id))!.error).toBe("CI failed in atlas: build, lint.");

		// All pass: merged.
		gh.checks.set("*", { runs: [{ name: "build", status: "completed", conclusion: "success" }], statuses: [{ context: "lint", state: "success" }] });
		await enqueue([f.id]);
		await until(async () => (await state(f.id)) === "merged", 60_000, "merged once CI passed");

		// Merged by hand while the queue waits for its checks: the queue skips it as merged.
		gh.checks.set("*", { runs: [{ name: "build", status: "queued", conclusion: null }], statuses: [] });
		const h = await project("Paging", "paging.md", "- paging");
		await enqueue([h.id], { closeAfter: false });
		await until(async () => (await state(h.id)) === "checks", 60_000, "waiting for CI");
		await alex.json(`/v1/containers/${h.id}/merge`, { json: { method: "squash" } });
		await until(async () => (await state(h.id)) === "merged", 30_000, "the queue to notice");
		expect((await chatLines(h)).some((t) => t === "Merged by hand; the merge queue moves on.")).toBe(true);

		// Checks that never finish fail the item after the time limit.
		stack.api.deps.mergeQueue.checksTimeoutMs = 300;
		const i = await project("Export", "export.md", "- export");
		await enqueue([i.id]);
		await until(async () => (await state(i.id)) === "failed", 60_000, "the time limit");
		expect((await itemOf(i.id))!.error).toBe("CI checks did not finish in 0 minutes.");
		stack.api.deps.mergeQueue.checksTimeoutMs = 60 * 60_000;

		gh.checks.delete("*");
		await waitForChecks(false);
	}, 300_000);

	test.each([
		{ what: "a merge GitHub keeps refusing (a review is required) fails the item with GitHub's reason", name: "review", checks: false, limited: 0, refuse: (pr: number) => gh.refuseMerge.add(pr), error: "GitHub refused to merge: At least 1 approving review is required by reviewers with write access." },
		{ what: "a plain 403 is not a rate limit: missing Checks permissions still fail the item with github_checks_forbidden's message", name: "forbidden", checks: true, limited: 0, refuse: () => (gh.checksForbidden = true), error: "“Checks: read”" },
		// Each wait as long as retry-after.
		{ what: "GitHub's secondary limit 5 times in a row fails the item with a clear message", name: "secondary", checks: false, limited: 5, refuse: () => gh.rateLimit(5, 1, "secondary"), error: "GitHub kept refusing with its secondary rate limit (5 times in a row)" },
	])("$what", async ({ name, checks, limited, refuse, error }) => {
		await waitForChecks(checks);
		const r = await withPr(await project(name, `${name}.md`, `- ${name}`));
		const from = gh.requests.length;
		refuse(r.repos[0]!.pr!.number);
		await enqueue([r.id], { closeAfter: false });
		await until(async () => (await state(r.id)) === "failed", 60_000, "GitHub's refusal to fail the item");
		expect((await itemOf(r.id))!.error).toContain(error);
		const hits = calls(from).filter((c) => c.limited);
		expect(hits).toHaveLength(limited);
		for (let i = 1; i < hits.length; i++) expect(hits[i]!.at - hits[i - 1]!.at).toBeGreaterThanOrEqual(1000);
		gh.refuseMerge.clear();
		gh.checksForbidden = false;
		await waitForChecks(false);
	}, 120_000);

	test("GitHub's rate limit: the item waits for the reset without calling GitHub, says so once, and merges", async () => {
		const r = await withPr(await project("Rate limited", "rate.md", "- rate limited"));
		const from = gh.requests.length;
		gh.rateLimit(1, 2);
		await enqueue([r.id], { closeAfter: false });
		await until(async () => (await state(r.id)) === "merged", 60_000, "merged after the reset");
		const log = calls(from);
		const limited = log.findIndex((c) => c.limited);
		expect(limited).toBeGreaterThanOrEqual(0);
		// Nothing reached GitHub with the token until the reset it gave (epoch seconds, rounded up).
		const reset = Math.ceil(log[limited]!.at / 1000 + 2) * 1000;
		expect(log[limited + 1]!.at).toBeGreaterThanOrEqual(reset - 1000);
		expect(log.filter((c) => c.limited)).toHaveLength(1);
		const lines = (await chatLines(r)).filter((t) => t.startsWith("Merge queue: GitHub's API limit is reached; it carries on at "));
		expect(lines).toHaveLength(1);
		expect((await itemOf(r.id))!.error).toBeNull();

		// Fewer than 100 requests left of the hour: the queue waits for the reset instead of spending them.
		const s = await withPr(await project("Low budget", "budget.md", "- low budget"));
		const resetAt = Math.ceil(Date.now() / 1000) + 2;
		gh.budget = { remaining: 50, reset: resetAt };
		// A page load reads the budget off GitHub's answer.
		await container(s.id);
		const merges = gh.merges.length;
		await enqueue([s.id], { closeAfter: false });
		await until(async () => (await state(s.id)) === "merged", 60_000, "merged after the reset");
		gh.budget = null;
		expect(gh.merges.length).toBe(merges + 1);
		const merge = gh.requests.filter((c) => c.method === "PUT" && c.path.endsWith("/merge")).at(-1)!;
		expect(merge.at).toBeGreaterThanOrEqual(resetAt * 1000);
		expect((await chatLines(s)).filter((t) => t.startsWith("Merge queue: GitHub's API limit is reached"))).toHaveLength(1);
	}, 120_000);

	test("one project, checks off: merged with a handful of GitHub calls, its pull request read once", async () => {
		const p = await project("Few calls", "few.md", "- few calls");
		const from = gh.requests.length;
		await enqueue([p.id], { closeAfter: false });
		await until(async () => (await state(p.id)) === "merged", 60_000, "merged");
		// Open the pull request, read it once, merge it.
		expect(calls(from).map((c) => `${c.method} ${c.path.replace(/\d+$/, "{n}").replace(/\/\d+\//, "/{n}/")}`)).toEqual(["POST /repos/northport/atlas/pulls", "GET /repos/northport/atlas/pulls/{n}", "PUT /repos/northport/atlas/pulls/{n}/merge"]);
		expect(pullReads(from)).toHaveLength(1);
	}, 120_000);

	test("webhooks: other branches and pushes to main do not wake the queue; a burst about its pull request is one step", async () => {
		const mq = stack.api.deps.mergeQueue;
		await waitForChecks(true);
		gh.checks.set("*", { runs: [{ name: "build", status: "in_progress", conclusion: null }], statuses: [] });
		const p = await project("Webhooks", "webhooks.md", "- webhooks");
		// Only webhooks wake it while CI runs: its own polling is a minute away.
		mq.backoffMs = [60_000];
		await enqueue([p.id], { closeAfter: false });
		await until(async () => (await state(p.id)) === "checks", 60_000, "waiting for CI");
		await Bun.sleep(500);
		const pr = gh.pulls.find((x) => x.head === `${p.slug}`)!;
		const sha = await gh.git("northport/atlas", "rev-parse", `${p.slug}`);
		const main = await gh.git("northport/atlas", "rev-parse", "main");
		const from = gh.requests.length;

		// A push to main and its CI, another pull request, and a commit status on another branch: no step.
		for (let i = 0; i < 20; i++) {
			await webhook("check_run", { action: i % 3 === 2 ? "completed" : "created", check_run: { status: i % 3 === 2 ? "completed" : "in_progress", head_sha: main, pull_requests: [], check_suite: { head_branch: "main" } } });
			await webhook("check_suite", { action: "completed", check_suite: { status: "completed", head_sha: main, head_branch: "main", pull_requests: [] } });
			await webhook("pull_request", { action: "synchronize", pull_request: { number: 1, head: { ref: "someone-else", sha: "0".repeat(40) } } });
			await webhook("status", { sha: main, state: "success", branches: [{ name: "main" }] });
		}
		// Its own CI, still running: polling covers that.
		for (let i = 0; i < 20; i++) await webhook("check_run", { action: "created", check_run: { status: "in_progress", head_sha: sha, pull_requests: [{ number: pr.number }], check_suite: { head_branch: pr.head } } });
		await Bun.sleep(1_000);
		expect(calls(from)).toEqual([]);

		// Its CI finished: 20 events, one step.
		for (let i = 0; i < 20; i++) await webhook("check_run", { action: "completed", check_run: { status: "completed", head_sha: sha, pull_requests: [{ number: pr.number }], check_suite: { head_branch: pr.head } } });
		await until(() => pullReads(from).length > 0, 10_000, "a step");
		await Bun.sleep(1_000);
		expect(pullReads(from)).toHaveLength(1);
		// Another burst within the minute: the backoff is not cut short again.
		const after = gh.requests.length;
		for (let i = 0; i < 20; i++) await webhook("check_suite", { action: "completed", check_suite: { status: "completed", head_sha: sha, head_branch: pr.head, pull_requests: [{ number: pr.number }] } });
		await Bun.sleep(1_000);
		expect(calls(after)).toEqual([]);

		// CI passes; the next wake merges it.
		gh.checks.set("*", { runs: [{ name: "build", status: "completed", conclusion: "success" }], statuses: [] });
		shorten();
		mq.kick(wsId);
		await until(async () => (await state(p.id)) === "merged", 60_000, "merged once CI passed");
		gh.checks.delete("*");
		await waitForChecks(false);
	}, 180_000);

	test("an item left resolving by an API restart is looked at again, and the queue carries on with nobody watching", async () => {
		const j = await project("Tooltips", "tooltips.md", "- tooltips");
		// What a restart in the middle of a conflict turn leaves behind: the row says resolving, and no turn runs.
		const { mergeQueueItem } = await import("../../api/src/db/schema/index.ts");
		await stack.api.deps.db.insert(mergeQueueItem).values({ workspaceId: wsId, containerId: j.id, position: 1000, state: "resolving", queuedBy: alex.id, attempts: 1 });
		await stack.restartApi();
		shorten();
		await until(async () => (await state(j.id)) === "merged", 90_000, "merged after the restart");
		expect(gh.pulls.find((p) => p.head === `${j.slug}`)?.mergedAt).toBeTruthy();
	}, 180_000);

	test("Pause stops the queue, also across an API restart; Resume carries on; only editors do either", async () => {
		const p = await project("Breadcrumbs", "breadcrumbs.md", "- breadcrumbs");
		expect((await pause(viewer, true)).status).toBe(403);
		const paused = (await (await pause(alex, true)).json()) as MergeQueue;
		expect(paused.paused?.by?.name).toBe("Alex K");
		const merges = gh.merges.length;
		// Queuing while paused is allowed: it waits.
		expect((await enqueue([p.id])).status).toBe(200);
		expect((await container(p.id)).mergeQueue).toMatchObject({ state: "queued", position: 1, paused: true });

		await stack.restartApi();
		shorten();
		await until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner back");
		await Bun.sleep(1_500);
		expect(await state(p.id)).toBe("queued");
		expect(gh.merges.length).toBe(merges);
		expect((await queue()).paused).not.toBeNull();

		expect((await pause(viewer, false)).status).toBe(403);
		expect((await pause(alex, false)).status).toBe(200);
		await until(async () => (await state(p.id)) === "merged", 60_000, "merged once resumed");
		expect((await queue()).paused).toBeNull();
		const lines = await chatLines(p);
		// Paused before it was queued: only the projects in the queue are told, so this one hears only of the resume.
		expect(lines).not.toContain("Alex K paused the merge queue.");
		expect(lines).toContain("Alex K resumed the merge queue.");
	}, 180_000);

	test("Pause while the agent resolves conflicts stops its turn without using up an attempt; Resume resolves and merges", async () => {
		const [a, b] = await conflicting("legend");
		sabotage = "@@sleep 60000";
		await enqueue([a.id, b.id], { closeAfter: false });
		await until(async () => (await state(b.id)) === "resolving", 90_000, "the agent resolving");
		expect((await pause(alex, true)).status).toBe(200);
		expect(await itemOf(b.id)).toMatchObject({ state: "queued", attempts: 0 });
		await until(() => chatIdle(b), 20_000, "the agent's turn stopped");
		await Bun.sleep(1_000);
		expect(await state(b.id)).toBe("queued");

		sabotage = null;
		await pause(alex, false);
		await until(async () => (await state(b.id)) === "merged", 90_000, "merged after resuming");
		expect((await itemOf(b.id))!.attempts).toBe(1);
		expect(await gh.git("northport/atlas", "show", "main:legend.md")).toContain("- legend from the second");
	}, 240_000);

	test("the runner restarting while the agent resolves conflicts: the queue waits for it and carries on", async () => {
		const [a, b] = await conflicting("palette");
		sabotage = "@@sleep 60000";
		await enqueue([a.id, b.id], { closeAfter: false });
		await until(async () => (await state(b.id)) === "resolving", 90_000, "the agent resolving");

		// The runner process stops (an update, a reboot) and starts again on the same data directory.
		await runner.test.stop();
		await until(() => !stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner gone");
		sabotage = null;
		await Bun.sleep(1_000);
		expect(await state(b.id)).toBe("resolving");
		const again = createTestRunner({ RUNNER_DATA_DIR: runner.test.dataDir });
		restarted.push(again);
		await again.runner.connect(stack.api.url, runner.token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
		runner = { ...runner, test: again };

		await until(async () => (await state(b.id)) === "merged", 120_000, "merged after the runner came back");
		expect((await itemOf(b.id))!.attempts).toBeLessThanOrEqual(2);
		expect(await gh.git("northport/atlas", "show", "main:palette.md")).toContain("- palette from the second");
	}, 300_000);

	test("a merge left half done in a worktree (cut off by a restart) is finished by the agent, sent the files that conflict now, not the ones last measured", async () => {
		const b = await halfMerged("ribbons");

		// What the project last measured is out of date: it names a file that no longer conflicts.
		const containers = stack.api.deps.containers;
		const reposOf = containers.reposOf.bind(containers);
		containers.reposOf = (async (id: string) =>
			(await reposOf(id)).map((r) => (r.link.stats?.operation === "merge" ? { ...r, link: { ...r.link, stats: { ...r.link.stats, conflicted: ["stale.md"] } } } : r))) as typeof containers.reposOf;
		try {
			await enqueue([b.id]);
			await until(async () => (await chatLines(b)).some(isResolveRequest), 30_000, "the resolve request");
		} finally {
			containers.reposOf = reposOf;
		}
		const request = (await chatLines(b)).find(isResolveRequest)!;
		expect(request).toContain("- `ribbons.md`");
		expect(request).not.toContain("stale.md");
		await until(async () => (await state(b.id)) === "merged", 90_000, "merged");
		expect((await chatLines(b)).some((t) => t.startsWith("Merge queue: resolving conflicts in atlas (attempt 1 of 2)"))).toBe(true);
		expect(await gh.git("northport/atlas", "show", "main:ribbons.md")).toContain("- ribbons from the second");
	}, 240_000);

	test("one conflict on one base commit is said once, in the project's main chat, however often it is synced or pushed", async () => {
		const [a, b] = await conflicting("pins");
		await mergeByHand(a);
		// A second chat in the project, with something in it: conflicts are not said there.
		const other = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats?container=${b.id}`, { method: "POST" });
		await alex.json(`/v1/chats/${other.id}/messages`, { json: { text: "@@say here too" } });
		await until(async () => (await alex.json<Chat>(`/v1/chats/${other.id}`)).messages.some((m) => m.text === "here too"), 30_000, "the second chat");

		await withPr(b);
		const said = async () => (await chatLines(b)).filter((t) => t.includes("has conflicts with main")).length;
		await until(async () => (await container(b.id)).repos[0]!.pr?.mergeable === "conflicting", 20_000, "the conflict");
		await until(async () => (await said()) === 1, 10_000, "the conflict line");

		// Synced again, and again: the same base, nothing new to say.
		await container(b.id);
		await container(b.id);
		// A push that does not fix it (GitHub looks at it again) is the same conflict on the same base.
		await alex.json(`/v1/chats/${b.chatId}/messages`, { json: { text: "@@run cd atlas && echo more >> other.md && git add -A && git commit -q -m more" } });
		await until(() => chatIdle(b), 30_000, "the commit");
		await alex.json(`/v1/containers/${b.id}/push`, { method: "POST" });
		await container(b.id);
		expect((await container(b.id)).repos[0]!.pr?.mergeable).toBe("conflicting");
		expect(await said()).toBe(1);
		expect((await alex.json<Chat>(`/v1/chats/${other.id}`)).messages.filter((m) => m.text.includes("has conflicts with")).length).toBe(0);
	}, 240_000);

	test("GitHub refuses a step with a 422: the item fails at once with GitHub's reason", async () => {
		const p = await withPr(await project("Refused retarget", "refused.md", "- refused"));
		const branch = p.repos[0]!.branch;
		// The staging branch already holds the branch's commits: GitHub will not retarget its pull request there.
		await gh.git("northport/atlas", "branch", "staging-refused", branch);
		const from = gh.requests.length;
		await enqueue([p.id], { closeAfter: false, into: "staging-refused" });
		await until(async () => (await state(p.id)) === "failed", 30_000, "the item to fail");
		const reason = `Validation Failed: There are no new commits between base branch 'staging-refused' and head branch '${branch}'.`;
		const error = (await itemOf(p.id))!.error;
		expect(error).toContain("GitHub would not move");
		expect(error).toContain(`onto staging-refused: ${reason.replace(/\.$/, "")}.`);
		expect(error).toContain("nothing to merge into it");
		// Asked once: a refusal is not tried again as a hiccup would be.
		expect(calls(from).filter((c) => c.method === "PATCH" && /\/pulls\/\d+$/.test(c.path))).toHaveLength(1);
		expect(await chatLines(p)).toContain(`Merge queue: ${error}`);
		expect(gh.pulls.find((x) => x.head === branch)!.base).toBe("main");
		await alex.request(`/v1/workspaces/${wsId}/merge-queue/${p.id}`, { method: "DELETE" });
	}, 120_000);
});
