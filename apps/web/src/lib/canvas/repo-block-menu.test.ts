// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { BlockAction } from "@yard/shared/ui";
import { branchTags, matchBranches, orderBranches } from "./repo-branch-tags.ts";
import { menuOrder, repoMenuActions, type RepoMenuInput } from "./repo-block-menu.ts";

const ask: BlockAction = { id: "ask", label: "Ask the agent", icon: "chat" };
const more: BlockAction[] = [
	{ id: "comment", label: "Comment", overflow: true },
	{ id: "rename", label: "Rename", overflow: true },
];
const input: RepoMenuInput = { branch: "release/2.4", mainBranch: "release/2.4", canSwitch: true, readOnly: false, snapshot: false, canFlag: true, repoReadOnly: false, baseline: { text: "2h old", tone: "plain" }, ask, more };

describe("repo block menu", () => {
	test("This canvas, then On GitHub, then the generic entries, Remove from canvas last", () => {
		const menu = menuOrder(repoMenuActions(input));
		expect(menu.map((a) => a.id)).toEqual(["branch-reads", "read-only", "refresh-baseline", "merge-into", "open-github", "explore", "ask", "comment", "rename", "delete"]);
		expect(menu.filter((a) => a.section === "This canvas").map((a) => a.label)).toEqual(["Main branch", "Mark as read-only", "Refresh test baseline"]);
		expect(menu.at(-1)).toMatchObject({ label: "Remove from canvas…", tone: "danger" });
	});

	test("the hints: the main branch, the baseline's age, where projects merge (information only)", () => {
		const byId = Object.fromEntries(repoMenuActions(input).map((a) => [a.id, a]));
		expect(byId["branch-reads"]).toMatchObject({ hint: "release/2.4", submenu: true, disabled: false });
		expect(byId["refresh-baseline"]).toMatchObject({ hint: "2h old" });
		expect(byId["merge-into"]).toMatchObject({ hint: "release/2.4", disabled: true });
	});

	test("pull requests and branches are the block's buttons, not menu entries", () => {
		const ids = repoMenuActions(input).map((a) => a.id);
		expect(ids).not.toContain("pulls");
		expect(ids).not.toContain("branches");
	});

	test("read-only: the branch shows but cannot be changed, and nothing that edits is offered", () => {
		const ids = repoMenuActions({ ...input, readOnly: true }).map((a) => a.id);
		expect(ids).toEqual(["explore", "ask", "branch-reads", "merge-into", "open-github", "comment", "rename"]);
		expect(repoMenuActions({ ...input, readOnly: true }).find((a) => a.id === "branch-reads")?.disabled).toBe(true);
	});

	test("a reference repository offers Allow edits; a project's canvas has no Main branch", () => {
		const ids = repoMenuActions({ ...input, repoReadOnly: true, canSwitch: false }).map((a) => a.id);
		expect(ids).toContain("allow-edits");
		expect(ids).not.toContain("branch-reads");
	});

	test("other blocks keep their order: quick actions, then the others, the destructive one last", () => {
		const actions: BlockAction[] = [{ id: "delete", label: "Delete…", tone: "danger", overflow: true }, { id: "expand", label: "Expand" }, ...more, ask];
		expect(menuOrder(actions).map((a) => a.id)).toEqual(["expand", "ask", "comment", "rename", "delete"]);
	});
});

describe("branch list", () => {
	const names = ["feat/onboarding-flow", "ctr/docked-chat", "main", "release/2.4"];

	test("the default branch on top, the rest newest first as given", () => {
		expect(orderBranches(names, "main")).toEqual(["main", "feat/onboarding-flow", "ctr/docked-chat", "release/2.4"]);
		expect(orderBranches(names, null)).toEqual(names);
	});

	test("the search matches every word", () => {
		expect(matchBranches(names, "feat flow")).toEqual(["feat/onboarding-flow"]);
		expect(matchBranches(names, "")).toEqual(names);
	});

	test("tags: default, an open pull request (not a fork's), a project's worktree", () => {
		const tags = branchTags({
			names,
			defaultBranch: "main",
			pulls: [
				{ number: 176, branch: "feat/onboarding-flow" },
				{ number: 9, branch: "release/2.4", fork: true },
			],
			projects: ["ctr/docked-chat"],
		});
		expect(tags).toEqual({ main: ["default"], "feat/onboarding-flow": ["PR #176"], "ctr/docked-chat": ["in a project"] });
	});
});

describe("a request's repositories", () => {
	test("a worktree carries its branch choice; a read-only repository none", async () => {
		const { projectRepos } = await import("../workspace/request-repos.ts");
		const choices: Record<string, { base?: string; branch?: string }> = { r1: { branch: "feat/onboarding-flow" }, r2: { branch: "ignored" } };
		const repos = projectRepos(
			[
				{ repoId: "r1", mode: "worktree" as const },
				{ repoId: "r2", mode: "readonly" as const },
				{ repoId: "r3", mode: "worktree" as const },
			],
			(id) => choices[id] ?? {},
		);
		expect(repos).toEqual([{ repoId: "r1", mode: "worktree", branch: "feat/onboarding-flow" }, { repoId: "r2", mode: "readonly" }, { repoId: "r3", mode: "worktree" }]);
	});

	test("a read-only choice makes a worktree a read-only checkout, and gives a read-only repository the branch it reads", async () => {
		const { projectRepos } = await import("../workspace/request-repos.ts");
		const choices: Record<string, { base?: string; branch?: string; mode?: "readonly" }> = { r1: { mode: "readonly" }, r2: { mode: "readonly", branch: "release/2.4" }, r3: { mode: "readonly", branch: "fix/x" } };
		const repos = projectRepos(
			[
				{ repoId: "r1", mode: "worktree" as const },
				{ repoId: "r2", mode: "worktree" as const },
				{ repoId: "r3", mode: "readonly" as const },
			],
			(id) => choices[id] ?? {},
		);
		expect(repos).toEqual([{ repoId: "r1", mode: "readonly" }, { repoId: "r2", mode: "readonly", branch: "release/2.4" }, { repoId: "r3", mode: "readonly", branch: "fix/x" }]);
	});

	test("Ask reads a repository at the branch picked on its chip: the repository at that ref", async () => {
		const { readRefs } = await import("../workspace/request-repos.ts");
		const picked: Record<string, string> = { r1: "fix/login", r2: "main", r3: "fix/x" };
		const refs = readRefs(
			[
				{ kind: "repo", id: "r1", repoId: "r1", label: "atlas" },
				{ kind: "repo", id: "r2", repoId: "r2", label: "web@feat/a", ref: { type: "branch", name: "feat/a" } },
				{ kind: "block", id: "b1", repoId: "r3", blockType: "repo", label: "api" },
				{ kind: "repo", id: "r4", repoId: "r4", label: "docs@feat/b", ref: { type: "branch", name: "feat/b" } },
				{ kind: "doc", id: "d1", label: "Plan" },
			],
			(id) => picked[id] ?? "",
			() => "main",
		);
		expect(refs).toEqual([
			{ kind: "repo", id: "r1", repoId: "r1", label: "atlas@fix/login", ref: { type: "branch", name: "fix/login" } },
			// Picked back to the workspace's branch: the repository as it is.
			{ kind: "repo", id: "r2", repoId: "r2", label: "web" },
			{ kind: "block", id: "b1", repoId: "r3", blockType: "repo", label: "api" },
			{ kind: "repo", id: "r3", repoId: "r3", label: "api@fix/x", ref: { type: "branch", name: "fix/x" } },
			// Nothing picked: the branch it came in at stays.
			{ kind: "repo", id: "r4", repoId: "r4", label: "docs@feat/b", ref: { type: "branch", name: "feat/b" } },
			{ kind: "doc", id: "d1", label: "Plan" },
		]);
	});
});
