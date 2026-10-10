// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { contextCount, criteriaCount, moreLine, pinnedLine, planSteps, specOutline, worktreeLine, worktreesCount } from "./project-page.ts";

type Repo = components["schemas"]["ContainerRepo"];

const repo = (over: Partial<Repo> = {}): Repo => ({ repoId: "repo_1", slug: "atlas", fullName: "northport/atlas", mode: "worktree", branch: "ctr/bulk-select", base: "origin/main", additions: 0, deletions: 0, commits: 0, dirty: 0, pushed: false, unpushed: 0, aheadBase: 0, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [], worktreeRemoved: false, pr: null, ...over }) as Repo;

const SPEC = `# Add bulk select to the asset library

People select a batch of assets, then **delete** them or move them to a folder.
Reuse the bulk bar.

## Acceptance criteria

- [x] Shift-click selects a range of assets
- [ ] Delete asks once and offers Undo — Open: waiting for the design
- [ ] Works with [[block:blk_1]](Design rules)

\`\`\`md
- [ ] an example, not a criterion
\`\`\`
`;

describe("the Spec section's summary", () => {
	test("the title, the goal and every criterion, as they read", () => {
		const outline = specOutline(SPEC);
		expect(outline.title).toBe("Add bulk select to the asset library");
		expect(outline.goal).toBe("People select a batch of assets, then delete them or move them to a folder. Reuse the bulk bar.");
		expect(outline.criteria).toEqual([
			{ text: "Shift-click selects a range of assets", done: true },
			{ text: "Delete asks once and offers Undo", done: false },
			{ text: "Works with Design rules", done: false },
		]);
		expect(specOutline("")).toEqual({ title: "", goal: "", criteria: [] });
	});

	test("what is left out is counted before Open the spec", () => {
		expect(moreLine({ criteria: 5, shown: 2, steps: 4 })).toBe("3 more criteria and a plan in 4 steps.");
		expect(moreLine({ criteria: 3, shown: 2, steps: 0 })).toBe("1 more criterion.");
		expect(moreLine({ criteria: 2, shown: 2, steps: 1 })).toBe("A plan in 1 step.");
		expect(moreLine({ criteria: 0, shown: 0, steps: 0 })).toBe("");
		expect(criteriaCount(0, 5)).toBe("0 of 5 criteria");
		expect(criteriaCount(0, 0)).toBe("");
		expect(planSteps({ progress: null, plan: [{ text: "a", status: "pending" }] } as never)).toBe(1);
		expect(planSteps({ progress: { phases: [{ steps: [{}, {}] }, { steps: [{}] }] }, plan: [] } as never)).toBe(3);
	});
});

describe("the Worktrees section", () => {
	test("a worktree says its branch, its changes, its pull request, and the one thing that needs a look", () => {
		expect(worktreeLine(repo())).toEqual({ sub: "ctr/bulk-select", subMono: true, changes: "No changes yet", state: null, pr: null });
		expect(worktreeLine(repo({ additions: 12, deletions: 3, dirty: 2 }))).toMatchObject({ changes: "+12 −3", state: { label: "2 files not committed", tone: "warn" } });
		expect(worktreeLine(repo({ commits: 2 })).state).toEqual({ label: "2 commits not pushed", tone: "warn" });
		expect(worktreeLine(repo({ commits: 2, pushed: true, unpushed: 1 })).state).toEqual({ label: "1 commit not pushed", tone: "warn" });
		expect(worktreeLine(repo({ commits: 2, pushed: true })).state).toBeNull();
		expect(worktreeLine(repo({ conflicted: ["a.ts"], dirty: 1 })).state).toEqual({ label: "1 file in conflict", tone: "danger" });
		expect(worktreeLine(repo({ operation: "merge", conflicted: ["a.ts"] })).state).toEqual({ label: "A merge is half done", tone: "warn" });
		const open = { number: 12, url: "https://github.com/northport/atlas/pull/12", state: "open" as const, mergeable: "conflicting" as const, draft: false };
		expect(worktreeLine(repo({ commits: 1, pushed: true, pr: open }))).toMatchObject({ state: { label: "Conflicts with main", tone: "danger" }, pr: { number: 12, label: "Open", tone: "info" } });
		expect(worktreeLine(repo({ pr: { ...open, draft: true, mergeable: "mergeable" } })).pr?.label).toBe("Draft");
		expect(worktreeLine(repo({ commits: 1, pushed: false, pr: { ...open, state: "merged" } }))).toMatchObject({ state: null, pr: { label: "Merged", tone: "ok" } });
	});

	test("a read-only checkout says so, and a finished project's worktree that it was removed", () => {
		expect(worktreeLine(repo({ mode: "readonly", branch: "main" }))).toEqual({ sub: "Read-only, on main", subMono: false, changes: "", state: null, pr: null });
		expect(worktreeLine(repo({ worktreeRemoved: true, additions: 4, deletions: 1, dirty: 3 }))).toMatchObject({ sub: "ctr/bulk-select, worktree removed", changes: "+4 −1", state: null });
	});

	test("the heading counts what can be written to", () => {
		expect(worktreesCount([])).toBe("No repository");
		expect(worktreesCount([repo({ mode: "readonly" })])).toBe("None writable");
		expect(worktreesCount([repo()])).toBe("1 writable");
		expect(worktreesCount([repo(), repo({ mode: "readonly" })])).toBe("1 of 2 writable");
	});
});

describe("the Context section", () => {
	test("the heading and the From Pinned row count what there is", () => {
		expect(contextCount(3, 9)).toBe("3 linked, 9 pinned");
		expect(contextCount(0, 2)).toBe("2 pinned");
		expect(contextCount(0, 0)).toBe("Nothing linked");
		expect(pinnedLine(9, 1)).toBe("9 items, 1 left out");
		expect(pinnedLine(1, 0)).toBe("1 item");
	});
});
