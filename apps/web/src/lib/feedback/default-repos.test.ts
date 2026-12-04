// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { defaultRepoIds, needsRepoHint, type RepoOption } from "./default-repos.ts";

const repo = (id: string, extra: Partial<RepoOption> = {}): RepoOption => ({ repo: { id, fullName: `northport/${id}` }, status: "ready", readOnly: false, ...extra });
const form = { source: "form", from: null };
const followUp = (id: string | null) => ({ source: "project", from: { id } });
const none = () => null;

describe("the repositories a project from Feedback starts with", () => {
	test("the workspace's only writable repository", () => {
		expect(defaultRepoIds([form], [repo("atlas")], none)).toEqual(["atlas"]);
		// A reference repository or one still cloning is not one to start a project in.
		expect(defaultRepoIds([form], [repo("atlas"), repo("docs", { readOnly: true }), repo("new", { status: "cloning" })], none)).toEqual(["atlas"]);
		expect(defaultRepoIds([form], [repo("broken", { status: "error" })], none)).toEqual([]);
	});

	test("none when there are several and nothing says which", () => {
		expect(defaultRepoIds([form], [repo("atlas"), repo("menu")], none)).toEqual([]);
		expect(defaultRepoIds([form], [], none)).toEqual([]);
	});

	test("follow-ups get the repositories of the project they came from", () => {
		const projects: Record<string, string[]> = { ctr_1: ["menu", "atlas"], ctr_2: ["atlas", "gone"] };
		const of = (id: string) => projects[id] ?? null;
		const mounted = [repo("atlas"), repo("menu"), repo("billing")];
		expect(defaultRepoIds([followUp("ctr_1")], mounted, of)).toEqual(["menu", "atlas"]);
		// Several follow-ups: each repository once; one no longer mounted is left out.
		expect(defaultRepoIds([followUp("ctr_2"), followUp("ctr_1")], mounted, of)).toEqual(["atlas", "menu"]);
		// A deleted or unknown project falls back to the single-repository rule.
		expect(defaultRepoIds([followUp(null), followUp("ctr_9")], [repo("atlas")], of)).toEqual(["atlas"]);
		expect(defaultRepoIds([followUp("ctr_9")], mounted, of)).toEqual([]);
	});
});

describe("the no-repository hint", () => {
	test("only with no repository attached and several to choose from", () => {
		expect(needsRepoHint([], [repo("atlas"), repo("menu")])).toBe(true);
		expect(needsRepoHint(["atlas"], [repo("atlas"), repo("menu")])).toBe(false);
		expect(needsRepoHint([], [repo("atlas")])).toBe(false);
		expect(needsRepoHint([], [repo("atlas"), repo("docs", { readOnly: true })])).toBe(false);
	});
});
