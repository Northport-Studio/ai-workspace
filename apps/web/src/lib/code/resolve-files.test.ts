// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { filesToResolve } from "./resolve-files.ts";

/** A worktree whose base moves when it is fetched: the conflicts differ before and after. */
function moving() {
	const repo = { fetched: false, asked: [] as boolean[] };
	return {
		repo,
		fetch: async () => ((repo.fetched = true), true),
		conflicts: async () => (repo.asked.push(repo.fetched), repo.fetched ? ["apps/api/drizzle/meta/_journal.json", "apps/api/src/lib/containers.ts"] : ["README.md"]),
	};
}

describe("filesToResolve", () => {
	test("sends the conflicts as they are after the fetch, when the base moved", async () => {
		const { repo, fetch, conflicts } = moving();
		const files = await filesToResolve({ inProgress: false, conflicted: [], fetch, conflicts });
		expect(files).toEqual(["apps/api/drizzle/meta/_journal.json", "apps/api/src/lib/containers.ts"]);
		expect(repo.asked).toEqual([true]);
	});

	test("sends nothing when the fetch failed", async () => {
		const { repo, conflicts } = moving();
		expect(await filesToResolve({ inProgress: false, conflicted: [], fetch: async () => false, conflicts })).toBeNull();
		expect(repo.asked).toEqual([]);
	});

	test("a half-done merge sends its own conflicted files without fetching", async () => {
		const { repo, fetch, conflicts } = moving();
		expect(await filesToResolve({ inProgress: true, conflicted: ["a.ts"], fetch, conflicts })).toEqual(["a.ts"]);
		expect(repo.fetched).toBe(false);
	});
});
