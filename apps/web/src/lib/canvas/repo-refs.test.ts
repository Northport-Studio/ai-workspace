// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { intentsFor, projectRequest, type ProjectSource } from "./repo-refs.ts";

const pull: ProjectSource = { repoId: "r1", repo: "acme/atlas", branch: "feat/bulk", pull: { number: 42, title: "Bulk select", base: "main" } };
const branch: ProjectSource = { repoId: "r1", repo: "acme/atlas", branch: "release/2" };

describe("repo refs", () => {
	test("a pull request offers every intent, a branch only work and review", () => {
		expect(intentsFor(pull).map((i) => i.label)).toEqual(["Work on it", "Fix conflicts", "Fix review comments / CI", "Review"]);
		expect(intentsFor(branch).map((i) => i.id)).toEqual(["work", "review"]);
	});

	test("each intent fills in instructions that name the pull request, and a flow", () => {
		const work = projectRequest(pull, "work");
		expect(work.flow).toBe("spec");
		expect(work.instructions).toContain("#42 “Bulk select”");
		expect(projectRequest(pull, "conflicts")).toMatchObject({ flow: "direct" });
		expect(projectRequest(pull, "conflicts").instructions).toContain("origin/main");
		expect(projectRequest(pull, "checks").instructions).toContain("gh pr checks 42");
		expect(projectRequest(pull, "review").instructions).toContain("Do not change any code");
		expect(projectRequest(branch, "work").instructions).toContain("release/2");
	});
});
