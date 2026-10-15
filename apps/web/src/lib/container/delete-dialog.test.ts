// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { deleteSummary } from "./delete-dialog.ts";

type Container = components["schemas"]["Container"];
type Step = NonNullable<Container["progress"]>["phases"][number]["steps"][number];

const step = (text: string, status: Step["status"]): Step => ({ n: null, text, status, note: null, commit: null });
const project = (fields: Partial<Container> = {}): Container =>
	({ status: "ready", agentState: "idle", activity: null, plan: [], progress: null, criteria: { done: 0, total: 0 }, repos: [], ...fields }) as unknown as Container;
const progress = (steps: Step[], extra: Partial<NonNullable<Container["progress"]>> = {}): Container["progress"] => ({ state: "working", currentPhase: null, updated: "2026-10-15T10:00:00Z", lastAction: "Wired the API", phases: [{ title: null, steps }], ...extra });

describe("deleteSummary", () => {
	test("is null without the row, and when nothing was done", () => {
		expect(deleteSummary(null)).toBeNull();
		expect(deleteSummary(project())).toBeNull();
	});

	test("counts the progress file and names the step the running agent is on", () => {
		const summary = deleteSummary(project({ agentState: "running", progress: progress([step("Parser", "done"), step("API", "in_progress"), step("UI", "pending")]) }));
		expect(summary?.plan?.line).toBe("1/3 steps done, 1 in progress");
		expect(summary?.now).toBe("Now: API");
		expect(summary?.updated).toBeNull();
		expect(summary?.warnings).toEqual(["The agent is still working on it: deleting stops the agent."]);
	});

	test("shows the last action with its time once the agent stopped", () => {
		const summary = deleteSummary(project({ progress: progress([step("Parser", "done")]) }));
		expect(summary?.now).toBe("Last: Wired the API");
		expect(summary?.updated).toBe("2026-10-15T10:00:00Z");
		expect(summary?.warnings).toEqual([]);
	});

	test("names the blocked step and turns the bar yellow", () => {
		const summary = deleteSummary(project({ progress: progress([step("Parser", "done"), step("Migration", "blocked")], { state: "blocked" }) }));
		expect(summary?.now).toBe("Needs input: Migration");
		expect(summary?.plan?.warn).toBe(true);
	});

	test("counts criteria and warns of work not on GitHub", () => {
		const repo = { slug: "web", mode: "worktree", worktreeRemoved: false, dirty: 2, commits: 0, pushed: false, unpushed: 0, pr: null };
		const summary = deleteSummary(project({ criteria: { done: 2, total: 5 } as Container["criteria"], repos: [repo] as unknown as Container["repos"] }));
		expect(summary?.plan).toBeNull();
		expect(summary?.criteria).toBe("2 of 5 acceptance criteria ticked");
		expect(summary?.warnings).toEqual(["web has work that is not on GitHub yet: it is deleted with the project."]);
	});
});
