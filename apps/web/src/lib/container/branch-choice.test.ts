import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { BranchChoices as BranchChoicesType } from "./branch-choice.svelte.ts";

/*
 * Which branch each repository of a new project works on: a new branch from the workspace's, a new branch from another
 * one, or an existing one. What the create request carries, and what still needs a branch, follow the kinds offered.
 */

mock.module("#lib/api.ts", () => ({ api: {}, ApiRequestError, settle, unwrap }));

let BranchChoices: typeof BranchChoicesType;
beforeAll(async () => {
	({ BranchChoices } = await import("./branch-choice.svelte.ts"));
});

const make = (kinds?: (repoId?: string) => ("new" | "from" | "existing" | "readonly")[]) => new BranchChoices(() => "ws_1", kinds);

describe("BranchChoices", () => {
	test("a new branch from the workspace's is the default and asks for nothing", () => {
		const choices = make();
		expect(choices.of("repo_a")).toEqual({ kind: "new" });
		expect(choices.label("repo_a", "main")).toBe("New branch from main");
		expect(choices.body("repo_a")).toEqual({});
		expect(choices.unfinished).toEqual([]);
		expect(choices.into("repo_a", "main")).toBe("main");
	});

	test("a new branch from another one sends it as the base, and its pull request goes into it", () => {
		const choices = make();
		choices.set("repo_a", { kind: "from", branch: "" });
		expect(choices.label("repo_a", "main")).toBe("Pick a branch to start from");
		expect(choices.unfinished).toEqual(["repo_a"]);
		expect(choices.body("repo_a")).toEqual({});
		expect(choices.into("repo_a", "main")).toBe("main");
		choices.set("repo_a", { kind: "from", branch: "release/2.4" });
		expect(choices.label("repo_a", "main")).toBe("New branch from release/2.4");
		expect(choices.unfinished).toEqual([]);
		expect(choices.body("repo_a")).toEqual({ base: "release/2.4" });
		expect(choices.into("repo_a", "main")).toBe("release/2.4");
	});

	test("an existing branch is worked on as it is, its pull request going into the workspace's", () => {
		const choices = make();
		choices.set("repo_a", { kind: "existing", branch: "" });
		expect(choices.label("repo_a", "main")).toBe("Pick a branch to work on");
		expect(choices.unfinished).toEqual(["repo_a"]);
		choices.set("repo_a", { kind: "existing", branch: "feat/bulk-select" });
		expect(choices.label("repo_a", "main")).toBe("On feat/bulk-select");
		expect(choices.body("repo_a")).toEqual({ branch: "feat/bulk-select" });
		expect(choices.into("repo_a", "main")).toBe("main");
	});

	test("a kind that is not offered (a goal's) reads as a new branch, and comes back when it is again", () => {
		let goal = false;
		const choices = make(() => (goal ? ["new", "existing"] : ["new", "from", "existing"]));
		choices.set("repo_a", { kind: "from", branch: "" });
		choices.set("repo_b", { kind: "existing", branch: "fix/login" });
		expect(choices.kinds).toEqual(["new", "from", "existing"]);
		goal = true;
		expect(choices.kinds).toEqual(["new", "existing"]);
		expect(choices.of("repo_a")).toEqual({ kind: "new" });
		expect(choices.body("repo_a")).toEqual({});
		expect(choices.unfinished).toEqual([]);
		expect(choices.body("repo_b")).toEqual({ branch: "fix/login" });
		goal = false;
		expect(choices.of("repo_a")).toEqual({ kind: "from", branch: "" });
	});

	test("switching kinds keeps the branch picked so far", () => {
		const choices = make();
		choices.set("repo_a", { kind: "existing", branch: "feat/x" });
		// `setKind` loads the list for the picker: a failed read only marks it.
		choices.load = async () => {};
		choices.setKind("repo_a", "from");
		expect(choices.of("repo_a")).toEqual({ kind: "from", branch: "feat/x" });
		choices.setKind("repo_a", "new");
		expect(choices.of("repo_a")).toEqual({ kind: "new" });
	});

	test("a read-only checkout asks for no branch, reads the workspace's, and has no pull request", () => {
		const choices = make();
		choices.set("repo_a", { kind: "readonly", branch: "" });
		expect(choices.label("repo_a", "main")).toBe("Read-only");
		expect(choices.unfinished).toEqual([]);
		expect(choices.body("repo_a")).toEqual({ mode: "readonly" });
		expect(choices.into("repo_a", "main")).toBeNull();
		expect(choices.reads("repo_a", "main")).toBe("main");
		choices.pick("repo_a", "release/2.4");
		expect(choices.label("repo_a", "main")).toBe("Read-only at release/2.4");
		expect(choices.body("repo_a")).toEqual({ mode: "readonly", branch: "release/2.4" });
		expect(choices.reads("repo_a", "main")).toBe("release/2.4");
		// The workspace's branch picked reads as the default.
		choices.pick("repo_a", "main");
		expect(choices.label("repo_a", "main")).toBe("Read-only");
	});

	test("where only reading is offered (Ask, a read-only repository), read-only is the default", () => {
		const choices = make((repoId) => (repoId === "repo_ro" ? ["readonly"] : ["new", "from", "existing", "readonly"]));
		expect(choices.of("repo_ro")).toEqual({ kind: "readonly", branch: "" });
		expect(choices.kindsOf("repo_ro")).toEqual(["readonly"]);
		expect(choices.of("repo_a")).toEqual({ kind: "new" });
		expect(choices.body("repo_ro")).toEqual({ mode: "readonly" });
	});
});
