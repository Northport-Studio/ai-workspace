// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { BlockAction } from "@yard/shared/ui";
import { branchTags, matchBranches, orderBranches } from "./repo-branch-tags.ts";
import { menuOrder, repoMenuActions, type RepoMenuInput } from "./repo-block-menu.ts";

const ask: BlockAction = { id: "ask", label: "Ask the agent", icon: "message-square" };
const more: BlockAction[] = [
	{ id: "comment", label: "Comment", overflow: true },
	{ id: "rename", label: "Rename", overflow: true },
];
const input: RepoMenuInput = { branch: "release/2.4", mainBranch: "release/2.4", canSwitch: true, readOnly: false, snapshot: false, canFlag: true, repoReadOnly: false, baseline: { text: "2h old", tone: "plain" }, ask, more };

describe("repo block menu", () => {
	test("This canvas, then On GitHub, then the generic entries, Remove from canvas last; pull requests and branches are the block's buttons", () => {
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

	test("read-only: the branch shows but cannot be changed, and nothing that edits is offered", () => {
		const actions = repoMenuActions({ ...input, readOnly: true });
		expect(actions.map((a) => a.id)).toEqual(["explore", "ask", "branch-reads", "merge-into", "open-github", "comment", "rename"]);
		expect(actions.find((a) => a.id === "branch-reads")?.disabled).toBe(true);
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
