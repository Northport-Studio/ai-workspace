import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { defaultContext } from "./context.ts";
import { contextOf, one, told } from "./context-testing.ts";
import { buildPrompt } from "./prompt.ts";

/** A document with a note still flagged by an old canvas pin, another note, and a group with a note inside. */
function board() {
	const doc = new Y.Doc();
	const note = (title: string, extra: Record<string, unknown> = {}) => {
		const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
		return block.id;
	};
	const pinned = note("House rules", { pinned: true });
	const loose = note("Bulk select");
	const group = addBlock(doc, { type: "context", x: 0, y: 0, title: "Billing" }).id;
	const inside = note("Pricing", { parent: group });
	return { doc, pinned, loose, group, inside };
}

const prompt = { mode: "chat" as const, workspaceName: "Northport", repos: [], attachments: [], history: [], sender: "Hannah", message: "What is open?" };
const DEV = "sht_devdevdevdevdevdevdevdevde";

describe("the context of a request with nothing selected", () => {
	test("an account that never chose reads nothing on a board and everything linked in a project", () => {
		expect(defaultContext(undefined, false)).toBe("selected");
		expect(defaultContext(undefined, true)).toBe("all");
		expect(defaultContext({}, false)).toBe("selected");
		expect(defaultContext({}, true)).toBe("all");
		// Each place has its own setting.
		expect(defaultContext({ workspace: "workspace" }, false)).toBe("all");
		expect(defaultContext({ workspace: "workspace" }, true)).toBe("all");
		expect(defaultContext({ project: "selected" }, true)).toBe("selected");
		expect(defaultContext({ project: "selected" }, false)).toBe("selected");
	});

	test("nothing selected on a board: no block is told, an old pin included", async () => {
		const { doc } = board();
		const { context } = await contextOf(one(doc));
		expect(context.lines).toEqual([]);
		expect(buildPrompt({ ...prompt, context })).toContain("<context>\nNothing was selected, so no block of the canvas is given as context.");
		expect(buildPrompt({ ...prompt, context })).not.toContain("pinned");
	});

	test("the whole workspace lists every block, each with its file, nothing inlined", async () => {
		const { doc, pinned, loose, group, inside } = board();
		const built = (await contextOf(one(doc), { everything: true })).context;
		expect([pinned, loose, group, inside].map(told(built.lines))).toEqual([true, true, true, true]);
		// What is inside a group is listed under it.
		expect(built.lines.find((l) => l.includes(inside))).toStartWith("  - NOTE “Pricing”");
		// Nothing was selected: the message gets no chips.
		expect(built.refs).toEqual([]);
		const text = buildPrompt({ ...prompt, context: built, unselected: "all" });
		expect(text).toContain("<context>\nNothing was selected, so every block of the workspace's canvases is listed: Hannah's account is set to read the whole workspace.");
		expect(text).toContain("The context is files.");
		expect(text).not.toContain("About House rules.");
	});

	test("the whole workspace reads the other tabs too, each block once and named with its tab", async () => {
		const { doc } = board();
		const other = board();
		const sheets = new Map<string | null, Y.Doc>([[null, doc], [DEV, other.doc]]);
		const { context } = await contextOf(sheets, { everything: true, names: { [DEV]: "Dev" }, extra: [other.loose, other.loose].map((id) => ({ ref: { kind: "block" as const, id, scope: { sheetId: DEV } }, implicit: "default" as const })) });
		expect(context.lines).toContain(`- NOTE “Bulk select” [block ${other.loose}] — sheets/${DEV}/canvas/${other.loose}.md, sheets/${DEV}/.yard/canvas/${other.loose}.json (on the tab “Dev”)`);
		expect(context.lines.filter((l) => l.includes(other.loose))).toHaveLength(1);
	});

	test("only what is selected in a project: nothing linked is listed, only the spec is given", async () => {
		const { doc, pinned, loose, group, inside } = board();
		const { context } = await contextOf(one(doc), { project: true, everything: false });
		expect([pinned, loose, group, inside].map(told(context.lines))).toEqual([false, false, false, false]);
		const text = buildPrompt({ ...prompt, container: { slug: "bulk-select", title: "Bulk select", status: "ready", instructions: "", spec: "# Bulk select" }, context, unselected: "selected" });
		expect(text).toContain("<context>\nNothing was selected, so only the spec is given as context: Hannah's account is set to read only what is selected.");
		expect(text).not.toContain("everything linked to this project is listed");
	});

	test("a selection wins over either setting", async () => {
		const { doc, pinned, loose, group, inside } = board();
		for (const everything of [true, false]) {
			const { context } = await contextOf(one(doc), { picked: [loose], everything });
			expect([pinned, loose, group, inside].map(told(context.lines))).toEqual([false, true, false, false]);
			expect(context.refs.map((ref) => ref.id)).toEqual([loose]);
		}
	});
});
