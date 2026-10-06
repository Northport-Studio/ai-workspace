import { describe, expect, test } from "bun:test";
import type { ChatActivity } from "../contract/agent.ts";
import { ACTIVITY_STEPS, activityText, nextActivity, resetSteps, rowActivityText, writesSpec, type AgentActivity } from "./activity.ts";

const step = (label: string, done: boolean, extra: Partial<ChatActivity> = {}): ChatActivity => ({ id: label, kind: "read", label, done, ...extra });

describe("the live line", () => {
	test("a running step is said in the progressive, a finished one as it was labelled", () => {
		expect(activityText(step("Read schema.ts", false))).toBe("Reading schema.ts");
		expect(activityText(step("Read schema.ts", true))).toBe("Read schema.ts");
		expect(activityText(step("Wrote spec.md", false))).toBe("Writing spec.md");
		expect(activityText(step("Ran bun test", false))).toBe("Running bun test");
		expect(activityText(step("Searched doneBar", false))).toBe("Searching doneBar");
		expect(activityText(step("mcp__thing", false))).toBe("mcp__thing");
	});

	test("the newest unfinished step is the line; finished ones are kept, the last five", () => {
		expect(ACTIVITY_STEPS).toBe(5);
		let now: AgentActivity | null = null;
		for (const name of ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts"]) {
			now = nextActivity(now, step(`Read ${name}`, false));
			expect(now.text).toBe(`Reading ${name}`);
			now = nextActivity(now, step(`Read ${name}`, true));
		}
		expect(now!.steps).toEqual(["Read b.ts", "Read c.ts", "Read d.ts", "Read e.ts", "Read f.ts"]);
		expect(now!.writingSpec).toBe(false);
	});

	test("it is writing the spec from the first edit of spec.md on", () => {
		expect(writesSpec(step("Wrote spec.md", false, { kind: "edit", detail: "/home/u/workspace/task/spec.md" }))).toBe(true);
		expect(writesSpec(step("Read spec.md", false, { detail: "spec.md" }))).toBe(false);
		expect(writesSpec(step("Edited notes.md", false, { kind: "edit", detail: "canvas/notes.md" }))).toBe(false);
		let now = nextActivity(null, step("Read a.ts", false));
		now = nextActivity(now, step("Wrote spec.md", false, { kind: "edit", detail: "spec.md" }));
		now = nextActivity(now, step("Read b.ts", false));
		expect(now.writingSpec).toBe(true);
	});

	test("a new working step starts with no finished steps, and keeps the live line", () => {
		expect(resetSteps(null)).toBeNull();
		let now = nextActivity(null, step("Read a.ts", true));
		now = nextActivity(now, step("Wrote spec.md", false, { kind: "edit", detail: "spec.md" }));
		expect(now.steps).toEqual(["Read a.ts"]);
		expect(resetSteps(now)).toEqual({ text: "Writing spec.md", steps: [], writingSpec: true });
		expect(now.steps).toEqual(["Read a.ts"]);
	});
});

describe("the line of a sidebar row", () => {
	test("a command reads without the cd and the environment in front of it", () => {
		expect(rowActivityText("Running cd ~/workspace/x && bun test")).toBe("Running bun test");
		expect(rowActivityText("Ran cd ~/workspace/x; git status")).toBe("Ran git status");
		expect(rowActivityText('Running cd "/tmp/a b" && cd web && CI=1 FOO="x y" bun run check')).toBe("Running bun run check");
		expect(rowActivityText("Running bun test")).toBe("Running bun test");
	});

	test("a command that only changes the folder says nothing", () => {
		expect(rowActivityText("Running cd ~/workspace/x")).toBeNull();
		expect(rowActivityText("Running cd ~/workspace/also-on-the-left-sidebar/ai-worksp…")).toBeNull();
		expect(rowActivityText("Running cd ~/workspace/x && …")).toBeNull();
	});

	test("other lines pass unchanged", () => {
		expect(rowActivityText("Reading schema.ts")).toBe("Reading schema.ts");
		expect(rowActivityText("Editing cd.ts")).toBe("Editing cd.ts");
	});
});
