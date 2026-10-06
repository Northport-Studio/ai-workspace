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

/** The queue's conflict turns run this script instead (the scripted agent then fails them). */
let sabotage: string | null = null;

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

	const shorten = () => {
		stack.api.deps.mergeQueue.backoffMs = [100, 200, 400];
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			const p = params as { prompt?: string };
			if (method === "agent.turn" && sabotage && p.prompt?.includes("started by Yard's merge queue")) p.prompt = p.prompt.replace(/<message>[\s\S]*?<\/message>/, `<message>\n${sabotage}\n</message>`);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
	};
	shorten();
	(globalThis as { reshorten?: () => void }).reshorten = shorten;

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
		expect(first).toBe(gh.pulls.find((p) => p.head === `ctr/${a.slug}`)!.number);
		expect(then).toBe(gh.pulls.find((p) => p.head === `ctr/${b.slug}`)!.number);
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
		expect(lines.some((t) => t.startsWith("Resolve the merge conflicts between") && t.includes("started by Yard's merge queue"))).toBe(true);
		expect(lines).toContain("Merged by the merge queue.");
		// Everyone in the workspace heard about it as it happened.
		expect(events.some((e) => e.name === "container.status" && (e.payload as { containerId: string }).containerId === b.id)).toBe(true);
		// "Wait for CI checks" is off: the checks were never read.
		expect(gh.checkReads).toBe(0);
	}, 240_000);

	test("GitHub says it conflicts but the base merges cleanly: pushed and merged without the agent", async () => {
		const e = await project("Empty state", "empty.md", "- empty state");
		// The base moves on after the project branched off (another project merged by hand).
		const before = await project("Loading state", "loading.md", "- loading state");
		await alex.json(`/v1/containers/${before.id}/push`, { method: "POST" });
		await alex.json(`/v1/containers/${before.id}/prs`, { json: {} });
		await alex.json(`/v1/containers/${before.id}/merge`, { json: { method: "merge" } });
		// Pushed and with a pull request already, opened by hand; GitHub calls it conflicting until it is pushed again.
		await alex.json(`/v1/containers/${e.id}/push`, { method: "POST" });
		const opened = await alex.json<Container>(`/v1/containers/${e.id}/prs`, { json: {} });
		gh.conflictUntilPush.set(opened.repos[0]!.pr!.number, null);
		await enqueue([e.id]);
		await until(async () => (await state(e.id)) === "merged", 60_000, "merged");
		expect((await itemOf(e.id))!.attempts).toBe(0);
		const lines = await chatLines(e);
		expect(lines.some((t) => t.startsWith("Merge queue: atlas conflicts with the base. Merging the base in."))).toBe(true);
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
		expect(await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { mergeQueueWaitForChecks: true } })).toMatchObject({ mergeQueueWaitForChecks: true });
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
		await alex.json(`/v1/containers/${other.id}/push`, { method: "POST" });
		await alex.json(`/v1/containers/${other.id}/prs`, { json: {} });
		expect((await alex.json<Container>(`/v1/containers/${other.id}/merge`, { json: { method: "squash" } })).repos[0]!.pr).toMatchObject({ state: "merged" });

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
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { mergeQueueWaitForChecks: false } });
	}, 300_000);

	test("a merge GitHub keeps refusing (a review is required) fails the item with GitHub's reason", async () => {
		const r = await project("Review needed", "review.md", "- needs a review");
		await alex.json(`/v1/containers/${r.id}/push`, { method: "POST" });
		const opened = await alex.json<Container>(`/v1/containers/${r.id}/prs`, { json: {} });
		gh.refuseMerge.add(opened.repos[0]!.pr!.number);
		await enqueue([r.id]);
		await until(async () => (await state(r.id)) === "failed", 60_000, "the refusal to fail the item");
		expect((await itemOf(r.id))!.error).toBe("GitHub refused to merge: At least 1 approving review is required by reviewers with write access.");
		gh.refuseMerge.clear();
	}, 120_000);

	test("an item left resolving by an API restart is looked at again, and the queue carries on with nobody watching", async () => {
		const j = await project("Tooltips", "tooltips.md", "- tooltips");
		// What a restart in the middle of a conflict turn leaves behind: the row says resolving, and no turn runs.
		const { mergeQueueItem } = await import("../../api/src/db/schema/index.ts");
		await stack.api.deps.db.insert(mergeQueueItem).values({ workspaceId: wsId, containerId: j.id, position: 1000, state: "resolving", queuedBy: alex.id, attempts: 1 });
		await stack.restartApi();
		(globalThis as { reshorten?: () => void }).reshorten?.();
		await until(async () => (await state(j.id)) === "merged", 90_000, "merged after the restart");
		expect(gh.pulls.find((p) => p.head === `ctr/${j.slug}`)?.mergedAt).toBeTruthy();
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
		(globalThis as { reshorten?: () => void }).reshorten?.();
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

	test("a merge left half done in a worktree (cut off by a restart) is finished by the agent, not refused", async () => {
		const [a, b] = await conflicting("badges");
		await alex.json(`/v1/containers/${a.id}/push`, { method: "POST" });
		await alex.json(`/v1/containers/${a.id}/prs`, { json: {} });
		await alex.json(`/v1/containers/${a.id}/merge`, { json: { method: "merge" } });
		// What a merge cut off in the middle leaves: MERGE_HEAD and conflict markers in the tree.
		await alex.json(`/v1/chats/${b.chatId}/messages`, { json: { text: "@@run cd atlas && git fetch -q origin && (git merge origin/main || true)" } });
		await until(() => chatIdle(b), 30_000, "the half merge");
		await until(async () => (await container(b.id)).repos[0]!.operation === "merge", 10_000, "the merge to show as half done");

		await enqueue([b.id]);
		await until(async () => (await state(b.id)) === "merged", 90_000, "merged");
		const lines = await chatLines(b);
		expect(lines.some((t) => t.startsWith("Merge queue: resolving conflicts in atlas (attempt 1 of 2)"))).toBe(true);
		expect(await gh.git("northport/atlas", "show", "main:badges.md")).toContain("- badges from the second");
	}, 240_000);
});
