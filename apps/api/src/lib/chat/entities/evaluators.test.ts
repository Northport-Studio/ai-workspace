import { beforeAll, describe, expect, test } from "bun:test";
import { bundleFiles, bundleText, collect, type EntityRef } from "@yard/shared/entity";
import { registerEntityEvaluators } from "./evaluators.ts";
import type { EntityHost } from "./host.ts";

const proto = {
	type: "prototype",
	id: "p1",
	title: "Bulk bar",
	dir: "prototypes/bulk",
	round: 2,
	request: undefined,
	screens: [
		{ id: "bar", name: "Bar", page: "round-2/bar.html", image: "round-2/shots/bar.png", kept: true },
		{ id: "old", name: "Old", image: "round-2/shots/old.png", kept: false },
	],
	comments: [
		{ id: "c1", screen: "bar", text: "Make it sticky", at: "2026-01-01", usedInRound: undefined, sentForRound: undefined },
		{ id: "c2", screen: "bar", text: "Done already", at: "2026-01-01", usedInRound: 1 },
	],
	changes: { changed: [{ what: "Bulk bar", why: "select many", screens: ["bar"] }], untouched: [{ what: "Side list" }] },
	sources: [],
} as never;

const docs: Record<string, { title: string; markdown: string; files: string[] }> = {
	doc_aaaaaa: { title: "Plan", markdown: "See [[project:bulk]](Bulk) and [[branch:api::feature/x]](api@feature/x) and [[doc:doc_bbbbbb]](Other)\n[[code:api/src/a.ts::feature/x#L2-3]](a.ts)", files: ["uploads/spec.pdf"] },
	doc_bbbbbb: { title: "Other", markdown: "Back to [[doc:doc_aaaaaa]](Plan)", files: [] },
};

const host: EntityHost = {
	doc: (id) => docs[id] ?? null,
	block: (id) => (id === "p1" ? proto : null),
	file: (path, from) => (path === "src/a.ts" && from?.ref === "feature/x" ? { text: "one\ntwo\nthree\nfour" } : path === "uploads/spec.pdf" ? { text: null, binary: true } : null),
	project: (id) => (id === "bulk" ? { title: "Bulk", spec: "# Spec", repos: [{ repoId: "r1", branch: "feature/x" }], links: [], files: [] } : null),
	research: () => null,
	canvas: () => null,
	repo: (id) => (id === "r1" ? { name: "api", defaultBranch: "main" } : null),
	branch: (_repo, name) => (name === "feature/x" ? { sha: "abcdef0123", ahead: 2, changedFiles: ["src/a.ts"] } : null),
	pr: (_repo, n) => (n === 7 ? { title: "Add bar", body: "Body", state: "open", head: "feature/x", base: "main", changedFiles: ["src/a.ts"], comments: [{ author: "ana", text: "LGTM" }] } : null),
	repoSlug: (id) => (id === "r1" ? "api" : undefined),
	repoIdOfSlug: (slug) => (slug === "api" ? "r1" : undefined),
};

beforeAll(registerEntityEvaluators);

describe("entity evaluators", () => {
	test("a doc brings its references and attachments, recursively, each once", async () => {
		const bundle = await collect({ kind: "doc", id: "doc_aaaaaa" }, { host });
		const kinds = bundle.children.map((c) => `${c.ref.kind}:${c.title}`);
		expect(kinds).toContain("project:Bulk");
		expect(kinds).toContain("repo-branch:api@feature/x");
		expect(kinds).toContain("doc:Other");
		// doc_bbbbbb points back at doc_aaaaaa: cut, not repeated.
		expect(bundle.children.find((c) => c.ref.id === "doc_bbbbbb")!.children).toEqual([]);
		expect(bundle.children.some((c) => c.ref.kind === "file" && c.ref.id === "uploads/spec.pdf")).toBe(true);
	});

	test("a repo file is read at its ref and cut to its lines", async () => {
		const bundle = await collect({ kind: "doc", id: "doc_aaaaaa" }, { host });
		const file = bundle.children.find((c) => c.ref.kind === "file" && c.ref.repo?.path === "src/a.ts")!;
		expect(file.text).toBe("two\nthree");
		expect(file.files).toEqual([{ path: "src/a.ts", root: "api", ref: "feature/x" }]);
		expect(bundleFiles(bundle).some((f) => f.ref === "feature/x")).toBe(true);
	});

	test("a prototype brings screens with kept state, pending comments only, and the change log", async () => {
		const bundle = await collect({ kind: "prototype", id: "p1" }, { host });
		expect(bundle.text).toContain("“Old” [old] — rejected (not kept)");
		expect(bundle.text).toContain("Make it sticky");
		expect(bundle.text).not.toContain("Done already");
		expect(bundle.text).toContain("Bulk bar");
		expect(bundle.files.map((f) => f.path)).toContain("round-2/bar.html");
	});

	test("a PR and a branch name the files they change; a missing one says it is gone", async () => {
		const pr = await collect({ kind: "repo-pr", id: "r1#7", repo: { repoId: "r1", ref: { type: "pr", name: "7", number: 7 } } }, { host });
		expect(pr.summary).toContain("feature/x → main");
		expect(pr.text).toContain("LGTM");
		const gone: EntityRef = { kind: "repo-branch", id: "r1@deleted", repo: { repoId: "r1", ref: { type: "branch", name: "deleted" } } };
		const missing = await collect(gone, { host });
		expect(missing.summary).toContain("is gone");
		expect(bundleText(missing)).toContain("Branch");
	});

	test("an investigation and a project have evaluators; a kind with none is missing, not a crash", async () => {
		expect((await collect({ kind: "project", id: "bulk" }, { host })).summary).toContain("api@feature/x");
		expect((await collect({ kind: "research", id: "r" }, { host })).summary).toContain("is gone");
		expect((await collect({ kind: "chat", id: "c" }, { host })).truncated).toBe("missing");
	});
});
