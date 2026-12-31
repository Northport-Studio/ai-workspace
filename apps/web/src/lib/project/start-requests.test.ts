// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { Block } from "@yard/shared/canvas";
import { gitItemRequest, pullRepo, pullSource, repoSourceRequest, selectionRequest, specBlockRequest } from "./start-requests.ts";

const block = (fields: Record<string, unknown>) => ({ x: 0, y: 0, w: 200, h: 100, title: "", ...fields }) as unknown as Block;
const titleOf = (b: Block) => (b as { title?: string }).title ?? "";

const note = block({ id: "n1", type: "note", title: "Bulk actions" });
const repo = block({ id: "r1", type: "repo", repoId: "rpo_1", slug: "atlas", title: "acme/atlas" });
const chatlog = block({ id: "c1", type: "chatlog", title: "Log" });

describe("what the canvas asks the Start work dialog for", () => {
	test("Create spec on a selection: the blocks as chips, their repositories, Plan first on", () => {
		const req = selectionRequest([note, repo, chatlog, note], titleOf);
		expect(req.text).toBe("");
		expect(req.links).toEqual([
			{ type: "canvas", ref: "block:n1", title: "Bulk actions" },
			{ type: "canvas", ref: "block:r1", title: "acme/atlas" },
		]);
		expect(req.repoIds).toEqual(["rpo_1"]);
		expect(req.planFirst).toBe(true);
	});

	test("Work (direct) has Plan first off", () => {
		expect(selectionRequest([note], titleOf, "direct").planFirst).toBe(false);
	});

	test("Write spec on a spec block: its title is the words, it and what it is about are chips", () => {
		const spec = block({ id: "s1", type: "note", title: "Spec: bulk delete" });
		const req = specBlockRequest(spec, [note], titleOf, "spec");
		expect(req.text).toBe("Spec: bulk delete");
		expect(req.links?.map((l) => l.ref)).toEqual(["block:s1", "block:n1"]);
		expect(req.planFirst).toBe(true);
		expect(specBlockRequest(block({ id: "s2", type: "note" }), [], titleOf, "direct")).toMatchObject({ text: "Untitled spec", planFirst: false });
	});

	test("New project from a pull request: its title and the instructions, the block and the repository at the PR", () => {
		const req = repoSourceRequest(repo, { repoId: "rpo_1", repo: "acme/atlas", branch: "fix-users", pull: { number: 42, title: "Fix users", base: "main" } }, "work", titleOf);
		expect(req.text?.split("\n")[0]).toBe("Fix users");
		expect(req.text).toContain("#42");
		expect(req.links?.[0]).toEqual({ type: "canvas", ref: "block:r1", title: "acme/atlas" });
		expect(req.links?.[1]).toMatchObject({ type: "branch", title: "atlas #42" });
		expect(req.links?.[1]?.ref.startsWith("repo:")).toBe(true);
		expect(req.repoIds).toEqual(["rpo_1"]);
		expect(req.idle).toBeUndefined();
	});

	test("Only create the branch makes the item and starts no agent", () => {
		const req = repoSourceRequest(repo, { repoId: "rpo_1", repo: "acme/atlas", branch: "feature" }, "branch", titleOf);
		expect(req.idle).toBe(true);
		expect(req.text).toBe("feature");
		expect(req.links?.[1]).toMatchObject({ title: "atlas @ feature" });
	});
});

describe("Make item from a branch or pull request", () => {
	test("a pull request: its title, a description with its commits, the PR as chip and as what the item starts from", () => {
		const req = gitItemRequest({ repoId: "rpo_1", repo: "acme/atlas", branch: "fix-login", base: "main", pull: { number: 12, title: "Fix the login redirect", url: "https://github.com/acme/atlas/pull/12" }, commits: ["Keep the next param", "Test the redirect"] });
		expect(req.text).toBe("Fix the login redirect\n\nFrom pull request #12 in acme/atlas (fix-login into main).\n\nCommits:\n- Keep the next param\n- Test the redirect");
		expect(req.links).toEqual([{ type: "branch", ref: "repo:rpo_1@rpo_1:pr:12", title: "atlas #12", href: "https://github.com/acme/atlas/pull/12" }]);
		expect(req.from).toEqual({ key: "repo:rpo_1@rpo_1:pr:12", title: "atlas #12" });
		expect(req).toMatchObject({ repoIds: ["rpo_1"], idle: true, heading: "Make item", planFirst: false });
	});

	test("a branch with no pull request, and many commits, says how many more", () => {
		const commits = Array.from({ length: 12 }, (_, i) => `Commit ${i + 1}`);
		const req = gitItemRequest({ repoId: "rpo_1", repo: "acme/atlas", branch: "feature", base: "main", pull: null, commits });
		expect(req.text?.split("\n")[0]).toBe("feature");
		expect(req.text).toContain("From the branch `feature` in acme/atlas, against main.");
		expect(req.text).toContain("- Commit 10\n- and 2 more");
		expect(req.from).toEqual({ key: "repo:rpo_1@rpo_1:branch:feature", title: "atlas @ feature" });
	});
});

describe("pullRepo and pullSource", () => {
	const REPOS = [{ id: "rpo_shed", slug: "shed-plans", fullName: "holm/shed-plans", defaultBranch: "main" }];
	test("finds the repo by slug, full name or id", () => {
		expect(pullRepo(REPOS, "shed-plans")?.id).toBe("rpo_shed");
		expect(pullRepo(REPOS, "holm/Shed-Plans")?.id).toBe("rpo_shed");
		expect(pullRepo(REPOS, "rpo_shed")?.id).toBe("rpo_shed");
		expect(pullRepo(REPOS, "other")).toBeNull();
	});
	test("takes the branch and title from the open pull", () => {
		const src = pullSource({ number: 12, url: null, label: "#12 Roof" }, REPOS[0]!, [{ number: 12, title: "Roof felt", url: "https://github.com/holm/shed-plans/pull/12", branch: "roof-order", base: "main" }]);
		expect(src).toEqual({ repoId: "rpo_shed", repo: "holm/shed-plans", branch: "roof-order", base: "main", pull: { number: 12, title: "Roof felt", url: "https://github.com/holm/shed-plans/pull/12" } });
	});
	test("falls back to the pull's head ref and the label", () => {
		const src = pullSource({ number: 3, url: null, label: "#3 Fix gutter" }, REPOS[0]!, []);
		expect(src.branch).toBe("pull/3/head");
		expect(src.base).toBe("main");
		expect(src.pull).toEqual({ number: 3, title: "Fix gutter", url: "https://github.com/holm/shed-plans/pull/3" });
	});
});
