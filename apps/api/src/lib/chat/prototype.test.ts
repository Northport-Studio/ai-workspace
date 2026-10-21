import { describe, expect, test } from "bun:test";
import { addBlock, connectBlocks, noteFragmentName, screenContextId, updateBlock } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { buildContext } from "./context.ts";
import { buildPrompt, prototypeInstructions, type PromptInput } from "./prompt.ts";

const none = { refs: [], lines: [], notes: [], repos: [], empty: false };
const base: Omit<PromptInput, "mode" | "message"> = { workspaceName: "Asset library", repos: [{ slug: "atlas", fullName: "northport/atlas", branch: "main" }], context: none, attachments: [], history: [], sender: "Alex" };

describe("what a prototype's agent is told", () => {
	test("the first round: capture, read the source, rebuild with the product's styles, render, write the manifest, hand it to the block", () => {
		const text = prototypeInstructions({ blockId: "blk_proto", sheetId: null, dir: "", round: 0, phone: false });
		expect(text).toContain("yard-shot url <address> -o <dir>/round-1/shots/today.png --viewport 1440x900");
		expect(text).toContain('"capture": true');
		expect(text).toContain("the read-only clone under repos/");
		expect(text).toContain("copy the real CSS and tokens into `<dir>/round-1/assets/`");
		expect(text).toContain("--viewport 1440x900");
		expect(text).toContain("only when asked");
		expect(text).toContain("`<dir>/prototype.json`");
		expect(text).toContain("yard-canvas prototype <dir> --block blk_proto`");
		expect(text).not.toContain("--sheet");
		expect(text).toContain("pick `prototypes/<slug>`");
		// No verdicts anywhere.
		expect(text).toContain("there is no approve or reject");
	});

	test("on another tab the command names it; with a phone size every screen is rendered twice; a known folder is said", () => {
		const text = prototypeInstructions({ blockId: "blk_proto", sheetId: "sht_0123456789abcdefghjkmnpqrs", dir: "prototypes/bulk-select", round: 2, phone: true });
		expect(text).toContain("yard-canvas prototype <dir> --block blk_proto --sheet sht_0123456789abcdefghjkmnpqrs");
		expect(text).toContain("Its folder is `prototypes/bulk-select` (that is `<dir>` below) and it shows round 2.");
		expect(text).toContain("shots/<screen>-phone.png --viewport 390x844");
		expect(text).toContain('"phone": "round-1/shots/bulk-bar-phone.png"');
	});

	test("with nothing to go on it asks first: what the page is for, the platform and the References choice; reference images are approved before building", () => {
		for (const text of [prototypeInstructions({ blockId: "blk_proto", sheetId: null, dir: "", round: 0, phone: false }), buildPrompt({ ...base, mode: "chat", message: "Mock up a bar" })]) {
			expect(text).toContain('When the request says "No context was given"');
			expect(text).toContain("do not build anything yet. End your reply with a `chat-questions` block");
			expect(text).toContain('**"References for the prototype"** (`choice`, always asked)');
			expect(text).toContain('"What is the page in this prototype for, and who uses it?"');
			expect(text).toContain('"Which platform is the prototype for?"');
			expect(text).toContain("each must say it is about the prototype to make, not about Yard or this chat");
			expect(text).toContain('"Research similar products and designs", "Find reference images for me to approve", or "No references, just start"');
			expect(text).toContain("save a few candidates to `uploads/refs/` and ask again with a `multi` question");
			expect(text).toContain("A request with context, or one clear enough to build from, starts at step 1 at once.");
		}
	});

	test("a refine makes the next round: commented screens reworked, the others copied, ids kept", () => {
		const text = prototypeInstructions({ blockId: "blk_proto", sheetId: null, dir: "prototypes/x", round: 1, phone: false });
		expect(text).toContain("make the next round in `<dir>/round-<n+1>/`");
		expect(text).toContain("a screen without one is copied unchanged");
		expect(text).toContain("is applied on every kept screen that shows it, which is then rendered again");
		expect(text).toContain("Keep every screen's id from round to round");
		expect(text).toContain("the earlier rounds stay listed");
	});

	test("the block's own chat gets these instructions; every other chat gets the short general ones and the mockup rule", () => {
		const own = buildPrompt({ ...base, mode: "chat", message: "Make a prototype: bulk select", block: { id: "blk_proto", type: "prototype", title: "Bulk select", sheetId: null, prototype: { dir: "", round: 0, phone: false } } });
		expect(own).toContain("# What a prototype is, and what you do here");
		expect(own).toContain("yard-canvas prototype <dir> --block blk_proto");
		expect(own).not.toContain("# Prototypes\n");
		const general = buildPrompt({ ...base, mode: "chat", message: "Mock up a bulk bar" });
		expect(general).toContain("# Prototypes\n");
		expect(general).toContain("yard-canvas prototype <dir> [--link <block>]...");
		expect(general).toContain("A mockup of a product page is a prototype, not a loose picture");
		// Other pictures an agent draws still keep their sources under .yard/sources/.
		expect(general).toContain(".yard/sources/<name>/");
		expect(general).not.toContain("# What a prototype is, and what you do here");
		// A project's agent is told the same command: it writes into the project's directory.
		const project = buildPrompt({ ...base, mode: "chat", message: "Prototype the bar", repos: [{ slug: "atlas", fullName: "northport/atlas", branch: "ctr/bulk", mode: "worktree" }], container: { slug: "bulk", title: "Bulk", status: "ready", instructions: "", spec: "" } });
		expect(project).toContain("# Prototypes\n");
	});
});

/** A board with a prototype of two screens (one with an open and a used comment), made from a note. */
function board() {
	const doc = new Y.Doc();
	const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Support thread" });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# Support thread\n", "test");
	const proto = addBlock(doc, {
		type: "prototype",
		x: 0,
		y: 0,
		title: "Bulk select",
		dir: "prototypes/bulk-select",
		round: 2,
		screens: [
			{ id: "delete", name: "Delete", page: "prototypes/bulk-select/round-2/delete.html", image: "prototypes/bulk-select/round-2/shots/delete.png", phone: "prototypes/bulk-select/round-2/shots/delete-phone.png" },
			{ id: "undo", name: "Undo", page: "prototypes/bulk-select/round-2/undo.html", image: "prototypes/bulk-select/round-2/shots/undo.png" },
		],
		comments: [
			{ id: "c1", screen: "delete", text: "Say how many assets.", author: "Alex", at: "2026-10-01T10:00:00.000Z" },
			{ id: "c2", screen: "delete", text: "Delete, not Remove.", author: "Alex", at: "2026-09-30T10:00:00.000Z", usedInRound: 2 },
		],
		sources: ["repos/atlas/src/routes/assets/+page.svelte", "https://app.northport.dev/assets"],
	});
	connectBlocks(doc, proto.id, note.id);
	return { doc, note: note.id, proto: proto.id };
}

describe("a prototype as chat context", () => {
	test("the selected block gives the folder, each screen's page and picture, the open comments and what it was made from", () => {
		const { doc, proto } = board();
		const built = buildContext(doc, [proto], (slug) => `repos/${slug}`);
		expect(built.refs).toEqual([{ id: proto, type: "prototype", title: "Bulk select" }]);
		const text = built.lines.join("\n");
		expect(text).toContain(`- PROTOTYPE “Bulk select” — prototypes/bulk-select/round-2/ (round 2, 2 screens`);
		expect(text).toContain("manifest prototypes/bulk-select/prototype.json");
		expect(text).toContain("screen “Delete” [delete] — page prototypes/bulk-select/round-2/delete.html, picture prototypes/bulk-select/round-2/shots/delete.png, at phone size prototypes/bulk-select/round-2/shots/delete-phone.png");
		expect(text).toContain("open comment (Alex): Say how many assets.");
		// A comment a round was made from is history: not sent again.
		expect(text).not.toContain("Delete, not Remove.");
		expect(text).toContain("screen “Undo” [undo]");
		expect(text).toContain("made from: repos/atlas/src/routes/assets/+page.svelte, https://app.northport.dev/assets");
	});

	test("single screens picked in the gallery narrow it to those screens", () => {
		const { doc, proto } = board();
		const built = buildContext(doc, [screenContextId(proto, "undo")], (slug) => `repos/${slug}`);
		expect(built.refs.map((r) => r.id)).toEqual([proto]);
		const text = built.lines.join("\n");
		expect(text).toContain("only this screen was selected");
		expect(text).toContain("screen “Undo” [undo]");
		expect(text).not.toContain("screen “Delete”");
	});

	test("used whole it is its kept screens and their comments; a screen not kept is only named as left out", () => {
		const { doc, proto } = board();
		updateBlock(doc, proto, { screens: [{ id: "delete", name: "Delete", page: "prototypes/bulk-select/round-2/delete.html", image: "prototypes/bulk-select/round-2/shots/delete.png", kept: false }, { id: "undo", name: "Undo", page: "prototypes/bulk-select/round-2/undo.html", image: "prototypes/bulk-select/round-2/shots/undo.png" }] });
		const text = buildContext(doc, [proto], (slug) => `repos/${slug}`).lines.join("\n");
		expect(text).toContain("used whole: its 1 kept screen");
		expect(text).toContain("screen “Undo” [undo] — page");
		expect(text).not.toContain("screen “Delete”");
		expect(text).not.toContain("Say how many assets.");
		expect(text).toContain("not kept, left out (and dropped from the next round): “Delete” [delete]");
	});

	test("one that is still being made says what was asked for; a project lists a linked one with the same paths", () => {
		const doc = new Y.Doc();
		const pending = addBlock(doc, { type: "prototype", x: 0, y: 0, title: "Share dialog", request: { what: "A share dialog for folders" } });
		expect(buildContext(doc, [pending.id], (slug) => `repos/${slug}`).lines[0]).toContain("not made yet (asked for: A share dialog for folders)");
		const { doc: project } = board();
		expect(buildContext(project, [], () => null, true).lines.join("\n")).toContain("page prototypes/bulk-select/round-2/undo.html");
	});
});

describe("the change log in a prototype's instructions", () => {
	test("the steps ask for changed (with why) and untouched entries; refine extends the log", () => {
		const text = prototypeInstructions({ blockId: "blk_proto", sheetId: null, dir: "prototypes/x", round: 2, phone: false });
		expect(text).toContain("what you deliberately changed and why");
		expect(text).toContain("`untouched`");
		expect(text).toContain("never a change unless it appears under `changed`");
		expect(text).toContain('"changes"');
		expect(text).toContain("Start the new round's `changes` from the previous round's log");
	});
});
