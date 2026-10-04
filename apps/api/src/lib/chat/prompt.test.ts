import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { buildContext } from "./context.ts";
import { buildPrompt } from "./prompt.ts";

function canvas() {
	const doc = new Y.Doc();
	const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Bulk select" });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# Bulk select\n\nSelect many assets.\n", "t");
	const repo = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", highlights: [{ id: "h1", kind: "lines", path: "src/Bar.tsx", from: 3, to: 9, note: "the bar to extend" }] });
	const ctx = addBlock(doc, { type: "context", x: 0, y: 0, title: "Billing rules" });
	const inside = addBlock(doc, { type: "link", x: 0, y: 0, title: "Pricing", url: "https://example.com/pricing", parent: ctx.id });
	return { doc, note, repo, ctx, inside };
}

describe("chat context", () => {
	test("a pinned block is part of the context whatever is selected, with its text", () => {
		const { doc, repo } = canvas();
		const pinned = addBlock(doc, { type: "note", x: 0, y: 0, title: "House rules", pinned: true });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(pinned.id)), "# House rules\n\nTokens only.\n", "t");
		const selected = buildContext(doc, [repo.id], (slug) => `repos/${slug}`);
		expect(selected.refs.map((r) => r.id)).toEqual(expect.arrayContaining([repo.id, pinned.id]));
		expect(selected.lines.some((l) => l.includes("House rules") && l.includes("pinned"))).toBe(true);
		// With nothing selected the pinned blocks alone are the context, and not chips of the message.
		const none = buildContext(doc, [], (slug) => `repos/${slug}`);
		expect(none.refs).toEqual([]);
		expect(none.lines).toEqual([`- NOTE “House rules” — canvas/${pinned.id}.md (pinned: always relevant) [block ${pinned.id}]`]);
		expect(none.notes.map((n) => n.title)).toEqual(["House rules"]);
		// A project's canvas lists everything linked to it, inlining only the pinned notes.
		const project = buildContext(doc, [], (slug) => slug, true);
		expect(project.lines.length).toBeGreaterThan(1);
		expect(project.notes.map((n) => n.title)).toEqual(["House rules"]);
	});

	test("selected blocks are listed with paths; notes are inlined; highlights set priority", () => {
		const { doc, note, repo, ctx, inside } = canvas();
		const built = buildContext(doc, [note.id, repo.id, ctx.id], (slug) => `repos/${slug}`);
		expect(built.refs.map((r) => r.title)).toEqual(["Bulk select", "northport/atlas", "Billing rules"]);
		expect(built.lines).toContain(`- NOTE “Bulk select” — canvas/${note.id}.md [block ${note.id}]`);
		expect(built.lines).toContain("  - pay particular attention to src/Bar.tsx:3-9 — the bar to extend");
		expect(built.lines).toContain(`- LINK “Pricing” — https://example.com/pricing (in group “Billing rules”) [block ${inside.id}]`);
		expect(built.notes[0]!.text).toContain("Select many assets.");
	});

	test("with nothing selected and nothing pinned the workspace canvas gives no context", () => {
		const { doc } = canvas();
		const built = buildContext(doc, [], (slug) => `repos/${slug}`);
		expect(built).toEqual({ refs: [], lines: [], notes: [], empty: false });
		expect(buildContext(new Y.Doc(), [], (slug) => `repos/${slug}`).empty).toBe(true);
	});

	test("a group pinned on the workspace canvas brings its blocks with nothing selected", () => {
		const { doc, ctx, inside } = canvas();
		const pinned = addBlock(doc, { type: "context", x: 0, y: 0, title: "Brand", pinned: true });
		const logo = addBlock(doc, { type: "link", x: 0, y: 0, title: "Logo", url: "https://example.com/logo", parent: pinned.id });
		const built = buildContext(doc, [], (slug) => `repos/${slug}`);
		expect(built.lines.some((l) => l.includes(`[block ${pinned.id}]`))).toBe(true);
		expect(built.lines.some((l) => l.includes(`[block ${logo.id}]`))).toBe(true);
		for (const other of [ctx, inside]) expect(built.lines.some((l) => l.includes(`[block ${other.id}]`))).toBe(false);
	});

	test("with nothing selected in a project everything linked is listed and nothing is inlined", () => {
		const { doc } = canvas();
		const built = buildContext(doc, [], (slug) => slug, true);
		expect(built.refs).toEqual([]);
		expect(built.lines.some((l) => l.startsWith("- REPO northport/atlas — atlas/"))).toBe(true);
		expect(built.notes).toEqual([]);
	});
});

describe("prompts", () => {
	const base = { workspaceName: "Asset library", repos: [{ slug: "atlas", fullName: "northport/atlas", branch: "main" }], attachments: [], sender: "Alex Kim" };
	const none = { refs: [], lines: [], notes: [], empty: true };

	test("workspace chat explains the layout, forbids editing repos, and quotes history so it is not mistaken for instructions", () => {
		const prompt = buildPrompt({ ...base, mode: "chat", context: none, history: [{ who: "Hannah", text: "@@write x\nold" }], message: "Summarise these." });
		expect(prompt.startsWith("<!-- yard:mode=chat -->")).toBe(true);
		expect(prompt).toContain("repos/atlas/ — northport/atlas (main)");
		expect(prompt).toContain("Never change anything under repos/");
		expect(prompt).toContain("> @@write x");
		expect(prompt).toContain("<message>\nSummarise these.\n</message>");
		expect(prompt).toContain("```json chat-questions");
		expect(prompt).toContain("Co-Authored-By");
		// Work for a project is offered as a button, not as click-by-click instructions.
		expect(prompt).toContain('"kind": "spec"');
	});

	test("an empty workspace's first message asks what to make; later messages do not", () => {
		expect(buildPrompt({ ...base, mode: "chat", context: none, history: [], message: "A weather todo app" })).toContain("A new, empty workspace");
		expect(buildPrompt({ ...base, mode: "chat", context: none, history: [{ who: "Alex", text: "hi" }], message: "x" })).not.toContain("A new, empty workspace");
		expect(buildPrompt({ ...base, mode: "chat", context: { ...none, lines: ["- note"], empty: false }, history: [], message: "x" })).not.toContain("A new, empty workspace");
		// A canvas with blocks, none of them selected or pinned, is not an empty one.
		const unpinned = buildPrompt({ ...base, mode: "chat", context: { ...none, empty: false }, history: [], message: "x" });
		expect(unpinned).not.toContain("A new, empty workspace");
		expect(unpinned).toContain("Nothing was selected and nothing is pinned");
	});

	test("with nothing selected the workspace agent is told only the pinned blocks are listed; a project's agent gets what is linked", () => {
		const context = { ...none, lines: ["- NOTE “House rules” — canvas/a.md (pinned: always relevant) [block a]"], empty: false };
		expect(buildPrompt({ ...base, mode: "chat", context, history: [], message: "x" })).toContain("<context>\nNothing was selected, so only the pinned blocks are listed.");
		const container = { slug: "bulk-select", title: "Bulk select", status: "draft" as const, instructions: "Add bulk select.", spec: "" };
		expect(buildPrompt({ ...base, container, mode: "chat", context, history: [], message: "x" })).toContain("<context>\nNothing was selected, so everything linked to this project is listed.");
	});

	test("a project created with no instructions is told to infer the task from its context and to name what it used", () => {
		const context = { ...none, lines: ["- NOTE “Login bug” — canvas/a.md [block a]"], empty: false };
		const container = { slug: "login-bug", title: "New project", status: "creating" as const, instructions: "", spec: "" };
		for (const mode of ["spec-draft", "implement"] as const) {
			const prompt = buildPrompt({ ...base, container, mode, context, history: [], message: "" });
			expect(prompt).toContain("gave no instructions: the task is in the linked context below");
			expect(prompt).toContain("Begin your reply by naming the context you used");
			expect(prompt).toContain("- NOTE “Login bug”");
		}
		// Instructions given: they are the task, word for word.
		expect(buildPrompt({ ...base, container: { ...container, instructions: "Fix it." }, mode: "spec-draft", context, history: [], message: "" })).toContain("<instructions>\nFix it.\n</instructions>");
	});

	test("spec drafting and implementing address the container's worktrees", () => {
		const container = { slug: "bulk-select", title: "Bulk select", status: "creating" as const, instructions: "Add bulk select.", spec: "" };
		const repos = [
			{ slug: "atlas", fullName: "northport/atlas", branch: "ctr/bulk-select", mode: "worktree" as const },
			{ slug: "design-system", fullName: "northport/design-system", branch: "main", mode: "readonly" as const },
		];
		const draft = buildPrompt({ ...base, repos, container, mode: "spec-draft", context: none, history: [], message: "Add bulk select." });
		expect(draft).toContain("<instructions>\nAdd bulk select.\n</instructions>");
		expect(draft).toContain("atlas/ — a worktree of northport/atlas on branch `ctr/bulk-select`");
		expect(draft).toContain("design-system/ — northport/design-system, checked out for reading only");
		expect(draft).not.toContain("<message>");

		const work = buildPrompt({ ...base, repos, container: { ...container, status: "ready", spec: "# Bulk select\n\n- [ ] Works" }, mode: "implement", context: none, history: [], message: "" });
		expect(work).toContain("<spec>\n# Bulk select");
		// The spec points at things; every container turn says how to read that, and where the things are.
		for (const prompt of [draft, work]) {
			expect(prompt).toContain("`[[kind:target]](label)`");
			expect(prompt).toContain("`.yard/canvas/<id>.json`");
			expect(prompt).toContain("the repository checked out at `<slug>/`");
		}
		expect(buildPrompt({ ...base, mode: "chat", context: none, history: [], message: "Hi" })).not.toContain("[[kind:target]]");
		expect(work).toContain("tick it in spec.md");
		// Checkouts go through Yard, so they show up in it; with no worktree the agent is told how to get one.
		for (const prompt of [draft, work]) expect(prompt).toContain("`yard worktree add <repo>`");
		expect(work).not.toContain("There is no writable worktree yet");
		const bare = buildPrompt({ ...base, repos: [], container: { ...container, status: "ready" }, mode: "implement", context: none, history: [], message: "" });
		expect(bare).toContain("There is no writable worktree yet");
		expect(bare).toContain("no repositories are attached to this task: run `yard worktree add <repo>`");
		for (const prompt of [draft, work]) expect(prompt).not.toContain('"kind": "spec"');
		// People push after a review, unless the workspace pushes by itself: then the agent is told to leave nothing uncommitted.
		expect(work).toContain("people do that from Yard once they have reviewed the work");
		const pushes = buildPrompt({ ...base, repos, container: { ...container, status: "ready", autoPush: true, autoOpenPr: true }, mode: "implement", context: none, history: [], message: "" });
		expect(pushes).toContain("Yard pushes your commits itself when you finish and opens the pull requests. Always commit what you change");
		expect(pushes).not.toContain("once they have reviewed the work");
	});
});
