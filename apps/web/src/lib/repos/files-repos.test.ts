// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ReposClient, WorkspaceRepo } from "./files-repos.svelte.ts";

const { FilesRepos, branchesOf, repoOfFolder } = await import("./files-repos.svelte.ts");

const repo = (slug: string, branch = "main", readOnly = false): WorkspaceRepo => ({
	repo: { id: `rep_${slug}`, slug, fullName: `o/${slug}`, description: null, private: false, defaultBranch: "main", parent: null, pullsTo: "self", createdAt: "" },
	status: "ready",
	state: "ready",
	error: null,
	errorAt: null,
	checkedAt: null,
	head: null,
	branch,
	readOnly,
});

describe("repositories in Files", () => {
	test("a folder under repos/<slug> is that repository's", () => {
		const repos = [repo("site"), repo("api")];
		expect(repoOfFolder(repos, "repos/api/src/lib")?.repo.slug).toBe("api");
		expect(repoOfFolder(repos, "repos")).toBeNull();
		expect(repoOfFolder(repos, "docs/repos/api")).toBeNull();
	});

	test("the ref picker marks the checked-out branch and dates the ones it knows", () => {
		const out = branchesOf({ branches: ["main", "feat/x"], current: "feat/x", details: [{ name: "main", commit: "a", date: "2026-12-01T00:00:00Z", subject: "" }] }, "feat/x");
		expect(out).toEqual([
			{ name: "main", current: false, updated: "2026-12-01T00:00:00Z" },
			{ name: "feat/x", current: true },
		]);
		expect(branchesOf(undefined, "main")).toEqual([{ name: "main", current: true }]);
	});

	test("checkout, fetch and read-only change the listed repository; a failure says so", async () => {
		const calls: string[] = [];
		const notes: string[] = [];
		let fail = false;
		const client: ReposClient = {
			list: async () => [repo("site")],
			branches: async () => ({ branches: ["main", "dev"], current: "main", details: [] }),
			checkout: async (_ws, _id, branch) => {
				calls.push(`checkout ${branch}`);
				if (fail) throw new Error("dirty tree");
				return repo("site", branch);
			},
			fetch: async () => (calls.push("fetch"), repo("site", "dev")),
			readOnly: async (_ws, _id, on) => (calls.push(`readonly ${on}`), repo("site", "dev", on)),
		};
		const repos = new FilesRepos(() => "prj_1", { notify: (text) => notes.push(text), client });
		await repos.load();
		expect(repos.repos.map((r) => r.branch)).toEqual(["main"]);
		expect(await repos.checkout("rep_site", "dev")).toBe(true);
		expect(repos.repos[0]!.branch).toBe("dev");
		await repos.setReadOnly("rep_site", true);
		expect(repos.repos[0]!.readOnly).toBe(true);
		fail = true;
		expect(await repos.checkout("rep_site", "main")).toBe(false);
		expect(repos.repos[0]!.branch).toBe("dev");
		expect(notes.at(-1)).toContain("dirty tree");
		expect(calls).toEqual(["checkout dev", "readonly true", "checkout main"]);
	});
});
