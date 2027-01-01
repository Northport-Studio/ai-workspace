// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { githubFileUrl, repoKey, repoNodes, splitRepoKey, type RepoListing } from "./repo-nodes.ts";

const ready = (files: string[], truncated = false): RepoListing => ({ status: "ready", files, truncated, error: null });
const repos = [
	{ slug: "atlas", fullName: "northport/atlas", branch: "main" },
	{ slug: "design-system", fullName: "northport/design-system", branch: "release/2", busy: "Cloning…" },
];

describe("repoNodes", () => {
	test("a repository is one row until it is unfolded, with its branch at the end", () => {
		const nodes = repoNodes(repos, () => undefined, () => false);
		expect(nodes.map((node) => [node.path, node.name, node.meta, node.icon, node.open])).toEqual([
			["atlas", "atlas", "main", "book-marked", false],
			["design-system", "design-system", "Cloning…", "book-marked", false],
		]);
	});

	test("an unfolded repository lists folders before files, under keys that name the repository", () => {
		const open = new Set(["atlas", "atlas/docs"]);
		const nodes = repoNodes(repos, (slug) => (slug === "atlas" ? ready(["README.md", "docs/design/tokens.md", "docs/roadmap.md", "src/index.ts"]) : undefined), (key) => open.has(key));
		expect(nodes.filter((node) => node.path.startsWith("atlas")).map((node) => `${"  ".repeat(node.depth)}${node.path}`)).toEqual([
			"atlas",
			"  atlas/docs",
			"    atlas/docs/design",
			"    atlas/docs/roadmap.md",
			"  atlas/src",
			"  atlas/README.md",
		]);
		expect(nodes.find((node) => node.path === "atlas/README.md")?.icon).toBe("file-text");
		expect(splitRepoKey("atlas/docs/roadmap.md")).toEqual({ slug: "atlas", path: "docs/roadmap.md" });
		expect(splitRepoKey(repoKey("atlas"))).toEqual({ slug: "atlas", path: "" });
	});

	test("while the files are listed, or when they cannot be, a line says so and nothing can be picked", () => {
		const states: Record<string, RepoListing | undefined> = { atlas: undefined, "design-system": { status: "error", files: [], truncated: false, error: "The computer is offline." } };
		const nodes = repoNodes(repos, (slug) => states[slug], () => true);
		expect(nodes.filter((node) => node.note).map((node) => [node.name, node.note])).toEqual([
			["Listing files…", "plain"],
			["The computer is offline.", "error"],
		]);
		// Keys stay unique, whatever a repository holds.
		expect(new Set(nodes.map((node) => node.path)).size).toBe(nodes.length);
	});
});

test("a file's address on GitHub keeps the slashes of the branch and escapes the rest", () => {
	expect(githubFileUrl("northport/atlas", "release/2", "docs/what is new?.md")).toBe("https://github.com/northport/atlas/blob/release/2/docs/what%20is%20new%3F.md");
});
