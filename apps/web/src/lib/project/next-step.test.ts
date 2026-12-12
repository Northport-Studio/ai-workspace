// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { doneBar } from "#lib/container/done-bar.ts";
import { doneNote, freshSuggestion, nextStep, signInTarget, type NextStepFacts } from "./next-step.ts";

const done = { kind: "review", head: "Ready", text: "Merge it", actions: [{ id: "merge", label: "Merge", primary: true }, { id: "close", label: "Close" }] } as unknown as NextStepFacts["done"];
const repo = { mode: "worktree", branch: "project/a", base: "origin/main", worktreeRemoved: false, slug: "atlas", commits: 0, dirty: 0 };
const facts = (over: Partial<NextStepFacts> & { status?: string; agentState?: string; error?: string | null } = {}): NextStepFacts => {
	const { status = "ready", agentState = "idle", error = null, ...rest } = over;
	return { container: { status, agentState, error, repos: [repo] } as never, canEdit: true, working: false, barText: "Step 1", failing: false, finished: false, signedOut: false, signedInAgain: false, starting: false, done, ...rest };
};
const primaries = (view: ReturnType<typeof nextStep>) => view.actions.filter((action) => action.primary).map((action) => action.label);
const ids = (view: ReturnType<typeof nextStep>) => view.actions.map((action) => action.id);

describe("the next step", () => {
	test("every state has at most one primary button, and the one its state is about", () => {
		const cases: [Parameters<typeof facts>[0], string, string[]][] = [
			[{ status: "draft" }, "draft", ["Start work"]],
			[{ working: true }, "working", []],
			[{ agentState: "awaiting_input" }, "needs-input", ["Merge"]],
			[{ finished: true }, "finished", ["Mark done"]],
			[{ agentState: "error", error: "boom" }, "stopped", ["Retry"]],
			[{ agentState: "idle" }, "stopped", ["Resume"]],
			[{ agentState: "error", signedOut: true }, "signed-out", ["Sign in again"]],
			[{ agentState: "error", signedOut: true, signedInAgain: true }, "signed-in-again", ["Try again"]],
			[{ status: "done" }, "done", ["Merge"]],
		];
		for (const [over, state, primary] of cases) {
			const view = nextStep(facts(over));
			expect(view.state).toBe(state as never);
			expect(primaries(view)).toEqual(primary);
		}
	});

	test("what each state also offers", () => {
		expect(ids(nextStep(facts({ status: "draft" })))).toEqual(["discard", "start"]);
		expect(nextStep(facts({ status: "draft" })).text).toBe("Nothing is built until you start. The agent then works in its own branch of atlas.");
		// A draft whose branch already has commits says so, and keeps the same actions.
		const withCommits = nextStep(facts({ status: "draft", container: { status: "draft", agentState: "idle", error: null, repos: [{ ...repo, commits: 2 }] } as never }));
		expect(withCommits.state).toBe("draft");
		expect(withCommits.text).toBe("2 commits are already on the branch of atlas. Starting carries on from them.");
		expect(ids(withCommits)).toEqual(["discard", "start"]);
		expect(ids(nextStep(facts({ working: true })))).toEqual(["stop"]);
		expect(ids(nextStep(facts({})))).toEqual(["back", "mark-done", "start"]);
		expect(ids(nextStep(facts({ signedOut: true })))).toEqual(["back", "mark-done", "start", "sign-in"]);
		// "Sign in again" never leaves the page: no link, the bar's controller opens a dialog over it.
		expect(nextStep(facts({ signedOut: true })).actions.at(-1)!.href).toBeUndefined();
	});

	test("Resolve conflicts spins while the base is fetched and the agent is asked, and stays pressed until its turn shows", () => {
		const conflict = { kind: "conflict", head: "PR conflicts", text: "atlas #1 conflicts with main", actions: [{ id: "resolve", label: "Resolve conflicts", primary: true, repo: "atlas", more: [{ id: "queue", label: "Queue for merge" }] }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: conflicts." }] } as unknown as NextStepFacts["done"];
		const idle = nextStep(facts({ status: "done", done: conflict }));
		expect(idle.actions[0]).toMatchObject({ label: "Resolve conflicts", primary: true });
		expect(idle.actions[0]!.pending).toBeFalsy();
		const view = nextStep(facts({ status: "done", done: conflict, resolving: true }));
		expect(view.actions[0]).toEqual({ id: "resolve", label: "Resolving…", primary: true, pending: true });
		expect(view.actions[1]).toMatchObject({ id: "merge", reason: "Merge PRs: conflicts." });
	});

	test("a viewer only watches; the branch line says where it merges", () => {
		expect(nextStep(facts({ canEdit: false, working: true })).actions).toEqual([]);
		expect(nextStep(facts({ canEdit: false })).actions).toEqual([]);
		expect(nextStep(facts({ working: true })).where).toBe("project/a into main");
	});

	test("a done project with criteria open and nothing to ship: Review criteria is the one button, Close project is not offered", () => {
		const container = { status: "done", agentState: "idle", error: null, repos: [], mergeQueue: null } as never;
		const view = nextStep(facts({ status: "done", container, done: doneBar(container, { done: 7, total: 10 }) }));
		expect(view.state).toBe("done");
		expect(view.head).toBe("7 of 10 met, 3 open");
		expect(primaries(view)).toEqual(["Review criteria"]);
		expect(ids(view)).not.toContain("close");
		expect(view.actions.find((action) => action.id === "criteria")!.more!.map((item) => item.label)).toEqual(["Continue working", "Accept as is"]);
		// Accepted: closing is the next step again.
		expect(primaries(nextStep(facts({ status: "done", container, done: doneBar(container, { done: 7, total: 10, accepted: true }) })))).toEqual(["Close project"]);
	});

	test("nothing left for git: the agent's suggested step leads, Close project stays beside it", () => {
		const container = { status: "done", agentState: "idle", error: null, repos: [], mergeQueue: null } as never;
		const bar = doneBar(container, { done: 0, total: 0 });
		expect(primaries(nextStep(facts({ status: "done", container, done: bar })))).toEqual(["Close project"]);
		const view = nextStep(facts({ status: "done", container, done: bar, suggested: "Write the spec" }));
		expect(view.state).toBe("done");
		expect(primaries(view)).toEqual(["Write the spec"]);
		expect(ids(view)).toEqual(["take-files", "close", "suggested"]);
		expect(view.note).toBe("Suggested by the agent");
		// A blank suggestion is none.
		expect(primaries(nextStep(facts({ status: "done", container, done: bar, suggested: "  " })))).toEqual(["Close project"]);
	});

	test("a step the state drives wins over the agent's suggestion", () => {
		const view = nextStep(facts({ status: "done", suggested: "Write the spec" }));
		expect(primaries(view)).toEqual(["Merge"]);
		expect(ids(view)).not.toContain("suggested");
		// Working, or waiting for an answer, the suggestion is not offered either.
		expect(ids(nextStep(facts({ working: true, suggested: "Write the spec" })))).toEqual(["stop"]);
		expect(primaries(nextStep(facts({ agentState: "awaiting_input", suggested: "Write the spec" })))).toEqual(["Merge"]);
	});

	test("a prototype's open comments: Refine leads where nothing else is waiting", () => {
		const container = { status: "done", agentState: "idle", error: null, repos: [], mergeQueue: null } as never;
		const bar = doneBar(container, { done: 0, total: 0 });
		const view = nextStep(facts({ status: "done", container, done: bar, suggested: "Build round 2", refine: { count: 1 } }));
		expect(primaries(view)).toEqual(["Refine with 1 comment"]);
		expect(ids(view)).toEqual(["take-files", "close", "suggested", "refine"]);
		expect(view.note).toBe("Comments to refine");
		// A draft: Refine leads, Start work stays beside it.
		const draft = nextStep(facts({ status: "draft", refine: { count: 3, loading: true } }));
		expect(primaries(draft)).toEqual(["Refine with 3 comments"]);
		expect(ids(draft)).toEqual(["discard", "start", "refine"]);
		expect(draft.actions.find((action) => action.id === "refine")?.loading).toBe(true);
		// No comments, no Refine.
		expect(ids(nextStep(facts({ status: "draft", refine: { count: 0 } })))).toEqual(["discard", "start"]);
	});

	test("git's step keeps the lead over Refine, and working or waiting offers neither", () => {
		const view = nextStep(facts({ status: "done", refine: { count: 2 } }));
		expect(primaries(view)).toEqual(["Merge"]);
		expect(ids(view)).toEqual(["refine", "merge", "close"]);
		expect(ids(nextStep(facts({ working: true, refine: { count: 2 } })))).toEqual(["stop"]);
		expect(ids(nextStep(facts({ agentState: "awaiting_input", refine: { count: 2 } })))).not.toContain("refine");
	});

	test("a message sent after the progress file was saved makes the suggestion stale", () => {
		const saved = "2026-12-11T10:00:00Z";
		expect(freshSuggestion(" Write the spec ", saved, null)).toBe("Write the spec");
		expect(freshSuggestion("Write the spec", saved, "2026-12-11T09:59:00Z")).toBe("Write the spec");
		expect(freshSuggestion("Write the spec", saved, saved)).toBe("Write the spec");
		expect(freshSuggestion("Write the spec", saved, "2026-12-11T10:00:01Z")).toBeNull();
		// Without a time to compare against, the step stays; without a step there is nothing to offer.
		expect(freshSuggestion("Write the spec", null, "2026-12-11T10:00:01Z")).toBe("Write the spec");
		expect(freshSuggestion("Write the spec", "soon", "2026-12-11T10:00:01Z")).toBe("Write the spec");
		expect(freshSuggestion("  ", saved, null)).toBeNull();
		expect(freshSuggestion(null, saved, null)).toBeNull();
	});
});

describe("a project whose setup failed or waits", () => {
	test("setup failed: Setup failed, its reason and Retry setup; never writing the spec", () => {
		const view = nextStep(facts({ status: "creating", agentState: "error", error: "Cloning northport/game: git-lfs is not installed on the runner's machine." }));
		expect(view).toMatchObject({ state: "setup-failed", head: "Setup failed", text: "Cloning northport/game: git-lfs is not installed on the runner's machine.", tone: "danger" });
		expect(primaries(view)).toEqual(["Retry setup"]);
		expect(ids(view)).toEqual(["close", "retry-setup"]);
		expect(view.text).not.toContain("writing the spec");
	});
	test("a viewer sees why setup failed, without the buttons", () => {
		const view = nextStep(facts({ status: "creating", agentState: "error", error: "boom", canEdit: false }));
		expect(view).toMatchObject({ state: "setup-failed", text: "boom", actions: [] });
	});
	test("setup waits on a clone: it says which repository", () => {
		expect(nextStep(facts({ status: "creating", agentState: "idle", waitingOn: "northport/game" })).text).toBe("Waiting for northport/game to finish cloning.");
		expect(nextStep(facts({ status: "creating", agentState: "idle" })).text).toBe("The agent is writing the spec.");
	});
});

describe("where Sign in again goes", () => {
	const expired = (id: string, provider: string) => ({ id, provider, status: "expired", auth: "login" });
	const base = { canSignInHere: true, refused: null, accounts: [], provider: "claude" };

	test("the account the bar saw refused first", () => {
		expect(signInTarget({ ...base, refused: [{ id: "a1", provider: "codex" }], accounts: [expired("a2", "claude")] })).toEqual({ kind: "dialog", provider: "codex", accountId: "a1" });
	});

	test("else an account signed out now, the project's agent first", () => {
		expect(signInTarget({ ...base, refused: [], accounts: [expired("a1", "codex"), expired("a2", "claude")] })).toEqual({ kind: "dialog", provider: "claude", accountId: "a2" });
		expect(signInTarget({ ...base, accounts: [expired("a1", "codex")] })).toEqual({ kind: "dialog", provider: "codex", accountId: "a1" });
		expect(signInTarget({ ...base, accounts: [{ id: "k", provider: "claude", status: "expired", auth: "api_key" }] })).toEqual({ kind: "dialog", provider: "claude", accountId: null });
	});

	test("else the project's agent's own sign-in, else Account → Agents over this page", () => {
		expect(signInTarget(base)).toEqual({ kind: "dialog", provider: "claude", accountId: null });
		expect(signInTarget({ ...base, provider: null })).toEqual({ kind: "account" });
		expect(signInTarget({ ...base, canSignInHere: false, refused: [{ id: "a1", provider: "codex" }] })).toEqual({ kind: "account" });
	});
});

describe("the header's few words for a done project", () => {
	test("say the step, not the sentence, which the done state keeps for its tooltip", () => {
		expect(doneNote({ kind: "push", head: "Done" })).toBe("Push, then open pull requests");
		expect(doneNote({ kind: "push", head: "Commits to push" })).toBe("Push the new commits");
		expect(nextStep(facts({ status: "done" })).note).toBe("Merge when it is approved");
		expect(nextStep(facts({ status: "done" })).text).toBe("Merge it");
	});
});
