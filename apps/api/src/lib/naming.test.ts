import { describe, expect, test } from "bun:test";
import { buildNamePrompt, humanizeSlug, isSlugBranch, namedBranch, parseNameReply, uniqueBranch } from "./naming.ts";

describe("project naming", () => {
	test("the reply Claude gave with no tools (apps/runner/src/agent/adapters/__fixtures__/claude-name.jsonl) is a name", () => {
		const reply = '```json\n{"title": "Fix login redirect loop on expiry", "branch": "fix/login-redirect-loop-expiry"}\n```';
		const name = parseNameReply(reply);
		expect(name).toEqual({ title: "Fix login redirect loop on expiry", type: "fix", slug: "login-redirect-loop-expiry" });
		expect(namedBranch(name!)).toBe("fix-login-redirect-loop-expiry");
	});

	test("a branch keeps fix- and docs- in front of its slug and drops every other kind", () => {
		expect(namedBranch({ type: "docs", slug: "crons-guide" })).toBe("docs-crons-guide");
		expect(namedBranch({ type: "feat", slug: "main" })).toBe("main-project");
		for (const type of ["feat", "chore", "style", "refactor"] as const) expect(namedBranch({ type, slug: "bulk-select" })).toBe("bulk-select");
	});

	test("a bare branch line is enough; the title comes from the slug", () => {
		expect(parseNameReply("feat/bulk-select-assets")).toEqual({ title: "Bulk select assets", type: "feat", slug: "bulk-select-assets" });
	});

	test("what is not a name is refused: no type, an unknown type, a sign-in banner, nothing", () => {
		expect(parseNameReply("")).toBeNull();
		expect(parseNameReply('{"title": "Something", "branch": "bulk-select"}')).toBeNull();
		expect(parseNameReply("wip/bulk-select")).toBeNull();
		expect(parseNameReply("Not logged in · Please run /login")).toBeNull();
		expect(parseNameReply("fix/please-run-login")).toBeNull();
	});

	test("slugs and titles are cut to size and cleaned", () => {
		const name = parseNameReply(JSON.stringify({ title: "  A very long title that goes on and on about everything the project will do.  ", branch: "FEAT/Some--Weird__Slug-that-is-much-longer-than-forty-characters-" }))!;
		expect(name.slug).toBe("some-weird-slug-that-is-much-longer-than");
		expect(name.slug.length).toBeLessThanOrEqual(40);
		expect(name.title.length).toBeLessThanOrEqual(60);
		expect(name.title.endsWith(".")).toBe(false);
		expect(humanizeSlug("fix-login-redirect-2")).toBe("Login redirect 2");
		expect(humanizeSlug("feat/")).toBe("");
	});

	test("branch names are unique in the repository", () => {
		const taken = new Set(["a", "a-2"]);
		expect(uniqueBranch("b", (b) => taken.has(b))).toBe("b");
		expect(uniqueBranch("a", (b) => taken.has(b))).toBe("a-3");
		expect(uniqueBranch("x", () => true)).toBeNull();
	});

	test("a project's own plain branch is its slug, or its slug with the number uniqueBranch put on it", () => {
		expect(isSlugBranch("stateless-app", "stateless-app")).toBe(true);
		expect(isSlugBranch("stateless-app-3", "stateless-app")).toBe(true);
		expect(isSlugBranch("stateless-app-ui", "stateless-app")).toBe(false);
		expect(isSlugBranch("stateless-app-", "stateless-app")).toBe(false);
		expect(isSlugBranch("fix-login", "stateless-app")).toBe(false);
	});

	test("the prompt carries the instructions, the context's titles and excerpts, and says what to do without instructions", () => {
		const prompt = buildNamePrompt({ instructions: "", context: [{ title: "Login bug", excerpt: "Users are\n\nsent back to /login after expiry" }], repos: ["northport/atlas"] });
		expect(prompt.split("\n")[0]).toBe("<!-- yard:mode=name -->");
		expect(prompt).toContain("(none: the project works from the linked material alone)");
		expect(prompt).toContain("- Login bug: Users are sent back to /login after expiry");
		expect(prompt).toContain("- northport/atlas");
		expect(prompt).toContain("Do not call any tools");
	});
});
