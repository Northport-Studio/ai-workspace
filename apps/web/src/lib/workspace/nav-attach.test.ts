// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { registeredEntityKinds } from "@yard/shared/entity";
import { attachTargetOf, dropOutcome, dropRefusal, routeDrop, targetLabel, type TargetNames } from "./nav-attach.ts";

describe("routeDrop", () => {
	test("targets", () => {
		expect(attachTargetOf({ kind: "doc" })).toBe("doc");
		expect(attachTargetOf({ kind: "prototype" })).toBe("prototype");
		expect(attachTargetOf({ kind: "file" })).toBeNull();
	});
	test("a doc takes prototypes, docs and files; not itself", () => {
		expect(routeDrop({ kind: "doc", id: "a" }, { kind: "prototype", id: "p" })).toBe("doc");
		expect(routeDrop({ kind: "doc", id: "a" }, { kind: "file", id: "f" })).toBe("doc");
		expect(routeDrop({ kind: "doc", id: "a" }, { kind: "doc", id: "a" })).toBe("rejected");
	});
	test("a project takes blocks, docs and files, not projects", () => {
		expect(routeDrop({ kind: "project", id: "p" }, { kind: "doc", id: "d" })).toBe("project");
		expect(routeDrop({ kind: "project", id: "p" }, { kind: "project", id: "q" })).toBe("rejected");
	});
	test("a project takes anything that may be context: a task, a chart, a mod's kind, a monitor, a chat", () => {
		const sources = [
			{ kind: "entity", id: "task:tsk_1" },
			{ kind: "entity", id: "chart:ent_1" },
			{ kind: "entity", id: "jira.issue:ent_2" },
			{ kind: "monitor", id: "mon_1" },
			{ kind: "chat", id: "c1" },
			{ kind: "stat", id: "st_1" },
		] as never[];
		for (const source of sources) expect(dropOutcome({ kind: "project", id: "p" }, source)).toEqual({ result: "attached", route: "project" });
		// A prototype still takes only what it lists.
		expect(routeDrop({ kind: "prototype", id: "p" }, { kind: "entity", id: "chart:ent_1" } as never)).toBe("rejected");
	});
	test("a prototype takes docs, files and repositories; a canvas and an investigation open", () => {
		expect(routeDrop({ kind: "prototype", id: "p" }, { kind: "doc", id: "d" })).toBe("prototype");
		expect(routeDrop({ kind: "prototype", id: "p" }, { kind: "project", id: "q" })).toBe("rejected");
		expect(routeDrop({ kind: "canvas", id: "c" }, { kind: "doc", id: "d" })).toBe("open");
		expect(routeDrop({ kind: "research", id: "r" }, { kind: "doc", id: "d" })).toBe("open");
	});
	test("a project, a canvas and a file go onto a doc; a project is refused with a reason", () => {
		for (const kind of ["project", "canvas", "file", "research", "prototype"] as const) expect(routeDrop({ kind: "doc", id: "d" }, { kind, id: "x" })).toBe("doc");
		expect(dropRefusal({ kind: "doc", id: "d" }, { kind: "doc", id: "d" })).toMatch(/itself/);
		expect(dropRefusal({ kind: "project", id: "p" }, { kind: "project", id: "q" })).toMatch(/does not take a project/);
		expect(dropRefusal({ kind: "file", id: "f" }, { kind: "doc", id: "d" })).toBe("Nothing can be dropped here");
	});
	test("a branch and a pull request go onto a doc, a project and a prototype", () => {
		const branch = { kind: "repo", id: "r1", repoId: "r1", ref: { type: "branch", name: "x" } } as const;
		const pr = { kind: "repo", id: "r1", repoId: "r1", ref: { type: "pr", name: "7", number: 7 } } as const;
		for (const source of [branch, pr]) {
			expect(routeDrop({ kind: "doc", id: "d" }, source)).toBe("doc");
			expect(routeDrop({ kind: "project", id: "p" }, source)).toBe("project");
			expect(routeDrop({ kind: "prototype", id: "p" }, source)).toBe("prototype");
		}
	});
});

describe("routeDrop of a repository", () => {
	const repo = { kind: "repo", id: "r1" } as const;
	test("goes into a doc and a project, and opens research", () => {
		expect(routeDrop({ kind: "doc", id: "d" }, repo)).toBe("doc");
		expect(routeDrop({ kind: "project", id: "p" }, repo)).toBe("project");
		expect(routeDrop({ kind: "research", id: "x" }, repo)).toBe("open");
	});
});

describe("every kind on every target", () => {
	const targets = ["doc", "project", "prototype", "research", "canvas"] as const;
	// The flat kind of an entity kind: a branch or pull request is a repo with a ref.
	const sources = registeredEntityKinds().map((kind) => {
		const ref = kind === "repo-branch" ? { type: "branch" as const, name: "main" } : kind === "repo-pr" ? { type: "pr" as const, name: "x", number: 1 } : kind === "repo-commit" ? { type: "commit" as const, name: "abc" } : undefined;
		const flat = ref ? "repo" : kind;
		return { kind: flat as never, id: `src-${kind}`, repoId: ref || kind === "repo" || kind === "file" ? "r1" : undefined, ref };
	});

	for (const target of targets) {
		test(`${target}: what it accepts is what it attaches, and a refusal has a reason`, () => {
			for (const source of sources) {
				const outcome = dropOutcome({ kind: target, id: "t" }, source);
				const refusal = dropRefusal({ kind: target, id: "t" }, source);
				if (outcome.result === "refused") {
					expect(outcome.reason.length).toBeGreaterThan(0);
					expect(refusal).toBe(outcome.reason);
					expect(routeDrop({ kind: target, id: "t" }, source)).toBe("rejected");
				} else {
					expect(refusal).toBeNull();
					expect(routeDrop({ kind: target, id: "t" }, source)).not.toBe("rejected");
				}
			}
		});
	}

	test("nothing is dropped on itself", () => {
		for (const target of targets) expect(dropOutcome({ kind: target, id: "same" }, { kind: target, id: "same" }).result).toBe("refused");
	});
});

describe("targetLabel", () => {
	const names: TargetNames = {
		doc: (id) => ({ d1: "Launch plan" })[id],
		prototype: (id) => ({ p1: "Checkout flow" })[id],
		project: (id) => ({ c1: "Billing revamp" })[id],
		sheet: (id) => ({ s1: "Roadmap", r1: "Why do signups drop?" })[id],
	};

	test("each kind of row is named by its own title", () => {
		expect(targetLabel("doc", "d1", names)).toBe("Launch plan");
		expect(targetLabel("canvas", "s1", names)).toBe("Roadmap");
		expect(targetLabel("prototype", "p1", names)).toBe("Checkout flow");
		expect(targetLabel("project", "c1", names)).toBe("Billing revamp");
		expect(targetLabel("research", "r1", names)).toBe("Why do signups drop?");
	});

	test("a row it does not know yet gets a plain name, never another row's", () => {
		expect(targetLabel("doc", "x", names)).toBe("Untitled");
		expect(targetLabel("canvas", "d1", names)).toBe("the canvas");
		expect(targetLabel("prototype", "x", names)).toBe("the prototype");
		expect(targetLabel("project", "x", names)).toBe("the project");
	});
});
