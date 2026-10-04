// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { doneBar } from "./done-bar.ts";

type Container = components["schemas"]["Container"];
type Repo = components["schemas"]["ContainerRepo"];

const repo = (patch: Partial<Repo> = {}): Repo => ({ repoId: "r1", slug: "atlas", fullName: "northport/atlas", mode: "worktree", branch: "ctr/x", base: "main", additions: 0, deletions: 0, commits: 0, dirty: 0, pushed: false, unpushed: 0, worktreeRemoved: false, pr: null, ...patch });
const project = (repos: Repo[]) => ({ repos }) as Container;
const pr = (state: "open" | "closed" | "merged") => ({ number: 7, url: "https://github.com/northport/atlas/pull/7", state });

/** The road as the bar shows it: `Push changes*` is the primary button, `(Open PRs →)` is disabled with a reason, `[…]` its dropdown. */
const road = (container: Container) => {
	const bar = doneBar(container);
	return `${bar.kind}: ${bar.actions.map((action) => (action.reason ? `(${action.label})` : action.primary ? `${action.label}*` : action.label) + (action.more ? ` [${action.more.map((item) => item.label).join(", ")}]` : "")).join(" | ")}`;
};

describe("the bar under a finished project's spec", () => {
	test("always has exactly one next step, every disabled button says why, and Close project is always there", () => {
		const cases = [
			project([]),
			project([repo({ mode: "readonly" })]),
			project([repo()]),
			project([repo({ dirty: 3 })]),
			project([repo({ commits: 2 })]),
			project([repo({ commits: 2, pushed: true })]),
			project([repo({ commits: 2, pushed: true, unpushed: 1 })]),
			project([repo({ commits: 2, pushed: true, pr: pr("open") })]),
			project([repo({ commits: 3, pushed: true, unpushed: 1, pr: pr("open") })]),
			project([repo({ commits: 2, pushed: true, pr: pr("merged"), worktreeRemoved: true })]),
			project([repo({ commits: 0, pr: pr("closed") })]),
			project([repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "design-system", commits: 1 })]),
		];
		for (const container of cases) {
			const bar = doneBar(container);
			expect(bar.actions.filter((action) => action.primary).length).toBe(1);
			expect(bar.actions.some((action) => action.primary && action.reason)).toBe(false);
			expect(bar.actions.filter((action) => action.id === "close" && !action.reason).length).toBe(1);
			expect(bar.text.length).toBeGreaterThan(20);
		}
	});

	test("says plainly when there is nothing to push, and offers the files instead", () => {
		expect(road(project([]))).toBe("no-repo: Take files into the workspace… | Close project*");
		expect(doneBar(project([])).text).toBe("No repository is attached, so there is nothing to push. What was made is in this project's files.");
		// A repository that is only read counts as none: nothing can be pushed from it.
		expect(road(project([repo({ mode: "readonly" })]))).toBe("no-repo: Take files into the workspace… | Close project*");
		expect(road(project([repo()]))).toBe("no-commits: Take files into the workspace… | Close project*");
		expect(doneBar(project([repo()])).text).toContain("Nothing was committed in atlas");
		expect(road(project([repo({ dirty: 3 })]))).toBe("uncommitted: Review and commit →* | Take files into the workspace… | Close project");
	});

	test("walks push → pull requests → merge → close", () => {
		expect(road(project([repo({ commits: 2 })]))).toBe("push: Push changes* | (Open PRs →) | Close project");
		expect(road(project([repo({ commits: 2, pushed: true })]))).toBe("open-prs: (Push changes) | Open PRs →* | Close project");
		expect(road(project([repo({ commits: 2, pushed: true, pr: pr("open") })]))).toBe("review: (Push changes) | Merge PRs & close project* [Merge PRs only] | Close project");
		// New commits after the pull request was opened can still be pushed.
		expect(road(project([repo({ commits: 3, pushed: true, unpushed: 1, pr: pr("open") })]))).toBe("review: Push changes | Merge PRs & close project* [Merge PRs only] | Close project");
		expect(road(project([repo({ commits: 2, pushed: true, pr: pr("merged"), worktreeRemoved: true })]))).toBe("merged: View merged PRs | Close project*");
		// One repository merged, another with commits still to push: the road goes on for that one.
		expect(road(project([repo({ commits: 2, pushed: true, pr: pr("merged") }), repo({ slug: "design-system", commits: 1 })]))).toBe("push: Push changes* | (Open PRs →) | Close project");
	});
});
