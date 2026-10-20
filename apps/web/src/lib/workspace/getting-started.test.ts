// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { type GuideSteps, guideGroups } from "./getting-started.ts";

const OPEN: GuideSteps = { repo: false, context: false, invite: false, work: false, spec: false, prototype: false, investigate: false, monitor: false, numbers: false, app: false };
const facts = { canAct: true, runnerOnline: true, docs: "Docs" };
const rows = (steps: GuideSteps, f = facts) => guideGroups(steps, f).flatMap((group) => group.rows);

describe("getting started", () => {
	test("ten steps in three groups, and only the first open one is primary", () => {
		const groups = guideGroups({ ...OPEN, repo: true, context: true }, { ...facts, repo: "northport/atlas" });
		expect(groups.map((g) => [g.title, g.rows.map((r) => r.id)])).toEqual([
			["Bring things in", ["repo", "context", "invite"]],
			["Ask for something", ["work", "spec", "prototype", "investigate"]],
			["Keep it running", ["monitor", "numbers", "app"]],
		]);
		const all = groups.flatMap((g) => g.rows);
		expect(all.filter((r) => r.primary).map((r) => r.id)).toEqual(["invite"]);
		// A done step says what the workspace holds and has no button.
		expect(all[0]).toEqual({ id: "repo", title: "Connect a repository", text: "northport/atlas is connected. Agents work in their own branch, never on main.", done: true });
		expect(all.filter((r) => r.action).map((r) => r.id)).toEqual(["invite", "work", "spec", "prototype", "investigate", "monitor", "numbers", "app"]);
	});

	test("a viewer gets no buttons; with the runner offline the steps that need it are off", () => {
		expect(rows(OPEN, { ...facts, canAct: false }).some((r) => r.action || r.primary)).toBe(false);
		expect(rows(OPEN, { ...facts, runnerOnline: false }).filter((r) => r.disabled).map((r) => r.id)).toEqual(["repo", "work", "spec", "prototype", "investigate"]);
		expect(rows({ ...OPEN, repo: true, context: true, invite: true, work: true, spec: true, prototype: true, investigate: true, monitor: true, numbers: true, app: true }).some((r) => r.primary || r.action)).toBe(false);
	});
});
