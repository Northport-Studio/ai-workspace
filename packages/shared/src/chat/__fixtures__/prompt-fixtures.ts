/**
 * Prompt fixtures (private content mode): the same canvases, specs, conversations and messages, from which the API
 * (from its replica and the database) and a private runner (from its own documents and chat files, given references)
 * must build byte for byte the same prompt. `prompts.golden.json` holds what the API built for them before prompts
 * moved to shared code; `prompt-parity.test.ts` checks both paths against it.
 */
import * as Y from "yjs";
import { addBlock, noteFragmentName, SPEC_FRAGMENT } from "../../canvas/index.ts";
import { applyMarkdownToFragment } from "../../doc/index.ts";

export interface FixtureMessage {
	role: "user" | "agent" | "system";
	/** For a person's message: who wrote it. */
	who?: string;
	text: string;
	/** A git line (shown to the agent); other system lines are not. */
	git?: boolean;
}

export interface PromptFixture {
	name: string;
	mode: "chat" | "spec-draft" | "implement";
	workspaceName: string;
	/** The documents, as Yjs state, by document id. */
	docs: Record<string, Uint8Array>;
	/** The document the message was sent from. */
	docId: string;
	/** Sheets the sender may open, other than the one the message came from: mirrors from them are followed. */
	places: { docId: string; prefix: string; name: string }[];
	container?: { slug: string; title: string; status: "creating" | "draft" | "ready" | "done"; instructions: string; autoPush?: boolean; autoOpenPr?: boolean };
	repos: { slug: string; fullName: string; branch: string; mode?: "worktree" | "readonly"; linkBranch?: string; readOnly?: boolean }[];
	sheet?: { sheetId: string; name: string; prefix: string };
	contextBlockIds: string[];
	attachments: string[];
	history: FixtureMessage[];
	sender: string;
	message: string;
	resumes?: boolean;
}

const state = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc);
const note = (doc: Y.Doc, markdown: string, extra: Record<string, unknown> = {}) => {
	const block = addBlock(doc, { type: "note", x: 0, y: 0, by: "Alex", ...extra } as never);
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), markdown, "fixture");
	return block;
};

const WS = "ws_fixture";
const SHEET = "sht_01j9fixture00000000000000";

export function promptFixtures(): PromptFixture[] {
	// The workspace canvas: a pinned note, a selected note, a repository with highlights, a group with a link inside, a
	// code excerpt, and a mirror of a note on another sheet.
	const canvas = new Y.Doc();
	const pinned = note(canvas, "# House rules\n\nTokens only. Never raw hex.\n", { pinned: true, id: "blk_pinned" });
	const brief = note(canvas, "# Bulk select\n\nTeams delete assets one at a time. Let them select a batch.\n\n- Delete\n- Move\n", { id: "blk_brief" });
	const repo = addBlock(canvas, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rep_atlas", slug: "atlas", by: "Alex", id: "blk_repo", highlights: [{ id: "h1", kind: "lines", path: "src/Bar.tsx", from: 3, to: 9, note: "the bar to extend" }, { id: "h2", kind: "dir", path: "src/assets", note: "" }] } as never);
	const group = addBlock(canvas, { type: "context", x: 0, y: 0, w: 300, h: 200, title: "Billing rules", by: "Hannah", id: "blk_group" } as never);
	addBlock(canvas, { type: "link", x: 0, y: 0, title: "Pricing", url: "https://example.com/pricing", by: "Hannah", parent: group.id, id: "blk_link" } as never);
	addBlock(canvas, { type: "code", x: 0, y: 0, repoBlockId: repo.id, repoId: "rep_atlas", path: "src/Bar.tsx", from: 1, to: 14, by: "Alex", id: "blk_code" } as never);
	addBlock(canvas, { type: "mirror", x: 0, y: 0, source: { doc: `sheet:${WS}:${SHEET}`, block: "blk_onsheet" }, by: "Alex", id: "blk_mirror" } as never);
	void pinned;

	const sheet = new Y.Doc();
	note(sheet, "# Research\n\nThree customers asked for undo.\n", { id: "blk_onsheet" });
	note(sheet, "# Sheet pin\n\nAlways on this sheet.\n", { id: "blk_sheetpin", pinned: true });

	const project = new Y.Doc();
	applyMarkdownToFragment(project.getXmlFragment(SPEC_FRAGMENT), "# Bulk select\n\n## Goal\n\nSelect many.\n\n## Acceptance criteria\n\n- [x] A checkbox per row\n- [ ] Delete them all\n", "fixture");
	note(project, "# Linked brief\n\nFrom the workspace.\n", { id: "blk_linked" });

	const docs = { [`ws:${WS}`]: state(canvas), [`sheet:${WS}:${SHEET}`]: state(sheet), [`ctr:${WS}:bulk-select`]: state(project) };
	const repos = [{ slug: "atlas", fullName: "northport/atlas", branch: "main" }, { slug: "design", fullName: "northport/design-system", branch: "main", readOnly: true }];
	const projectRepos = [
		{ slug: "atlas", fullName: "northport/atlas", branch: "yard/bulk-select", mode: "worktree" as const, linkBranch: "main" },
		{ slug: "design", fullName: "northport/design-system", branch: "main", mode: "readonly" as const, linkBranch: "main", readOnly: true },
	];
	const history: FixtureMessage[] = [
		{ role: "user", who: "Alex Kim", text: "What do we know about bulk select?" },
		{ role: "agent", text: `Three notes mention it.\n\n${"A long answer. ".repeat(120)}` },
		{ role: "system", text: "Hannah pushed atlas.", git: true },
		{ role: "system", text: "Workspace restarted." },
		{ role: "user", who: "Hannah Lee", text: "And undo?" },
	];
	return [
		{ name: "workspace chat with a selection, pins, a group and a mirror", mode: "chat", workspaceName: "Asset library", docs, docId: `ws:${WS}`, places: [{ docId: `sheet:${WS}:${SHEET}`, prefix: `sheets/${SHEET}/`, name: "Research" }], repos, contextBlockIds: [brief.id, group.id, repo.id, "blk_mirror", "blk_code"], attachments: ["uploads/mock.png"], history, sender: "Alex Kim", message: "Plan the first step." },
		{ name: "workspace chat from a sheet, nothing selected", mode: "chat", workspaceName: "Asset library", docs, docId: `sheet:${WS}:${SHEET}`, places: [], repos, sheet: { sheetId: SHEET, name: "Research", prefix: `sheets/${SHEET}/` }, contextBlockIds: [], attachments: [], history: [], sender: "Hannah Lee", message: "Summarise this sheet." },
		{ name: "a project's spec draft", mode: "spec-draft", workspaceName: "Asset library", docs, docId: `ctr:${WS}:bulk-select`, places: [], container: { slug: "bulk-select", title: "Bulk select", status: "creating", instructions: "Add bulk select to the asset table." }, repos: projectRepos, contextBlockIds: [], attachments: ["uploads/flow.png"], history: [], sender: "Alex Kim", message: "Add bulk select to the asset table." },
		{ name: "implementing a project's spec, pushed by Yard", mode: "implement", workspaceName: "Asset library", docs, docId: `ctr:${WS}:bulk-select`, places: [], container: { slug: "bulk-select", title: "Bulk select", status: "ready", instructions: "Add bulk select to the asset table.", autoPush: true, autoOpenPr: true }, repos: projectRepos, contextBlockIds: [], attachments: [], history: history.slice(0, 3), sender: "Alex Kim", message: "" },
		{ name: "a question in a project that is being implemented", mode: "chat", workspaceName: "Asset library", docs, docId: `ctr:${WS}:bulk-select`, places: [], container: { slug: "bulk-select", title: "Bulk select", status: "ready", instructions: "Add bulk select to the asset table." }, repos: projectRepos, contextBlockIds: ["blk_linked"], attachments: [], history, sender: "Hannah Lee", message: "Is delete done?" },
	];
}
