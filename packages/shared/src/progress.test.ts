import { describe, expect, test } from "bun:test";
import { PROGRESS_MAX_NEXT_STEP, PROGRESS_MAX_STEPS, PROGRESS_MAX_TEXT, parseProgressFile, progressFinished, summarizeProgress, tallySteps } from "./progress.ts";

const PHASED = `---
state: working            # planning | working | blocked | done
current_phase: 2
updated: 2026-10-04T18:40:00Z
last_action: "Wiring the progress event into the API"
---

## Phase 1: The progress file and its parser
- [x] 1. Parser in packages/shared — commit 3f2a1c9
- [x] 2. Contract field on Container

## Phase 2: Runner and API
- [~] 3. Runner reads .yard/progress.md
  Note: event emitted; still missing on runner reconnect.
- [ ] 4. API column and broadcast
- [!] 5. Migration — blocked: needs a decision on the column
`;

describe("parseProgressFile", () => {
	test("a flat list is one phase without a title", () => {
		const progress = parseProgressFile("---\nstate: working\n---\n\n- [x] 1. Read the code\n- [ ] 2. Write the parser\n");
		expect(progress).toEqual({
			state: "working",
			currentPhase: null,
			updated: null,
			lastAction: null,
			nextStep: null,
			phases: [
				{
					title: null,
					steps: [
						{ n: 1, text: "Read the code", status: "done", note: null, commit: null },
						{ n: 2, text: "Write the parser", status: "pending", note: null, commit: null },
					],
				},
			],
		});
		expect(summarizeProgress(progress!)).toMatchObject({ done: 1, active: 0, blocked: 0, total: 2, stuck: false, working: [], current: { n: 2 } });
	});

	test("next_step is the agent's suggested step, one line, clipped to a button's length", () => {
		expect(parseProgressFile("---\nstate: working\nnext_step: Write the spec   # after the prototype\n---\n")!.nextStep).toBe("Write the spec");
		expect(parseProgressFile('---\nnext_step: "Build   round 2"\n---\n')!.nextStep).toBe("Build round 2");
		expect(parseProgressFile("---\nnext_step:\n---\n")!.nextStep).toBeNull();
		expect(parseProgressFile(`---\nnext_step: ${"x".repeat(200)}\n---\n`)!.nextStep).toHaveLength(PROGRESS_MAX_NEXT_STEP);
	});

	test("a phased list keeps its phases, frontmatter, notes and commits", () => {
		const progress = parseProgressFile(PHASED)!;
		expect(progress).toMatchObject({ state: "working", currentPhase: 2, updated: "2026-10-04T18:40:00Z", lastAction: "Wiring the progress event into the API" });
		expect(progress.phases.map((phase) => phase.title)).toEqual(["The progress file and its parser", "Runner and API"]);
		expect(progress.phases[0]!.steps[0]).toEqual({ n: 1, text: "Parser in packages/shared — commit 3f2a1c9", status: "done", note: null, commit: "3f2a1c9" });
		expect(progress.phases[1]!.steps[0]!.note).toBe("event emitted; still missing on runner reconnect.");
		expect(summarizeProgress(progress)).toMatchObject({ done: 2, active: 1, blocked: 1, total: 5, stuck: true, working: [{ n: 3 }], current: { n: 3 } });
	});

	test("all four step markers, unknown ones as pending, and none inside a code fence", () => {
		const progress = parseProgressFile("- [ ] a\n- [~] b\n- [x] c\n- [X] d\n- [!] e\n- [?] f\n* [] g\n")!;
		expect(progress.phases[0]!.steps.map((step) => step.status)).toEqual(["pending", "in_progress", "done", "done", "blocked", "pending", "pending"]);
		expect(progress.phases[0]!.steps[0]!.n).toBeNull();
		expect(parseProgressFile("- [x] 1. Real\n```\n- [ ] 2. Example\n```\n")!.phases[0]!.steps).toHaveLength(1);
	});

	test("notes: several lines, continuations, and only under a step", () => {
		const progress = parseProgressFile("  Note: orphan\n- [~] 1. Step\n  Note: first\n  more of it\n  Note: second\nText at the margin\n  Note: not this\n- [ ] 2. Next\n")!;
		expect(progress.phases[0]!.steps[0]!.note).toBe("first more of it\nsecond");
		expect(progress.phases[0]!.steps[1]!.note).toBeNull();
	});

	test("missing or bad frontmatter degrades to null fields", () => {
		const bare = parseProgressFile("## Phase 1: Only\n- [x] 1. Done\n")!;
		expect(bare).toMatchObject({ state: null, currentPhase: null, updated: null, lastAction: null });
		const bad = parseProgressFile("---\nstate: dancing\ncurrent_phase: two\nupdated: yesterday-ish\n---\n- [x] One\n")!;
		expect(bad).toMatchObject({ state: null, currentPhase: null, updated: null });
		// An unclosed fence is not frontmatter; its lines are ignored and the steps still read.
		expect(parseProgressFile("---\nstate: working\n- [ ] One\n")!.phases[0]!.steps).toHaveLength(1);
	});

	test("steps in several phases can be in progress at once: one count for the whole file and for each phase", () => {
		// The frontmatter still says phase 1; the marks say where the work is.
		const progress = parseProgressFile("---\nstate: working\ncurrent_phase: 1\n---\n## Phase 1: A\n- [x] 1. a\n- [~] 2. b\n## Phase 2: B\n- [~] 3. c\n- [!] 4. d\n- [ ] 5. e\n## Phase 3: C\n- [~] 6. f\n")!;
		expect(summarizeProgress(progress)).toMatchObject({ done: 1, active: 3, blocked: 1, total: 6, stuck: true, current: { n: 2 } });
		expect(summarizeProgress(progress).working.map((step) => step.n)).toEqual([2, 3, 6]);
		expect(progress.phases.map((phase) => tallySteps(phase.steps))).toEqual([
			{ done: 1, active: 1, blocked: 0, total: 2 },
			{ done: 0, active: 1, blocked: 1, total: 3 },
			{ done: 0, active: 1, blocked: 0, total: 1 },
		]);
		expect(tallySteps([])).toEqual({ done: 0, active: 0, blocked: 0, total: 0 });
	});

	test("an empty or unreadable file is null", () => {
		for (const text of ["", "  \n\n", null, "just some words\nand no steps", "\0\0\0binary"]) expect(parseProgressFile(text)).toBeNull();
		// Frontmatter alone is a plan not written yet.
		expect(parseProgressFile("---\nstate: planning\n---\n")).toMatchObject({ state: "planning", phases: [] });
	});

	test("oversized input is capped and does not throw", () => {
		const long = "y".repeat(5000);
		const lines = Array.from({ length: 1000 }, (_, i) => `- [x] ${i + 1}. ${long}\n  Note: ${long}`);
		const progress = parseProgressFile(`---\nlast_action: ${long}\n---\n## Phase 1: ${long}\n${lines.join("\n")}`)!;
		const steps = progress.phases.flatMap((phase) => phase.steps);
		expect(steps.length).toBeLessThanOrEqual(PROGRESS_MAX_STEPS);
		expect(steps.every((step) => step.text.length <= PROGRESS_MAX_TEXT && (step.note ?? "").length <= PROGRESS_MAX_TEXT)).toBe(true);
		expect(progress.lastAction!.length).toBeLessThanOrEqual(PROGRESS_MAX_TEXT);
		expect(progress.phases[0]!.title!.length).toBeLessThanOrEqual(PROGRESS_MAX_TEXT);
		expect(parseProgressFile("- [ ] x\n".repeat(2_000_000))!.phases[0]!.steps).toHaveLength(PROGRESS_MAX_STEPS);
	});
});

describe("progressFinished", () => {
	const file = (state: string, marks: string[]) => parseProgressFile(`---\nstate: ${state}\n---\n\n${marks.map((m, i) => `- [${m}] ${i + 1}. Step`).join("\n")}\n`);

	test("done with every step done is finished; a step not done, or a state other than done, is not", () => {
		expect(progressFinished(file("done", ["x", "x", "X"]))).toBe(true);
		expect(progressFinished(file("done", ["x", " "]))).toBe(false);
		expect(progressFinished(file("done", ["x", "!"]))).toBe(false);
		expect(progressFinished(file("working", ["x", "x"]))).toBe(false);
		expect(progressFinished(null)).toBe(false);
	});
});
