import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName, setExcludedPins } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { addContext, buildContext, defaultContext } from "./context.ts";
import { buildPrompt } from "./prompt.ts";

/** A document with a pinned note, a note that is not pinned, and a group with a note inside. */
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

const told = (built: { lines: string[] }) => (id: string) => built.lines.some((line) => line.includes(`[block ${id}]`));
const prompt = { mode: "chat" as const, workspaceName: "Northport", repos: [], attachments: [], history: [], sender: "Hannah", message: "What is open?" };

describe("the context of a request with nothing selected", () => {
	test("an account that never chose reads what was read before: the pinned blocks on a board, everything linked in a project", () => {
		expect(defaultContext(undefined, false)).toBe("pinned");
		expect(defaultContext(undefined, true)).toBe("all");
		expect(defaultContext({}, false)).toBe("pinned");
		expect(defaultContext({}, true)).toBe("all");
		// Each place has its own setting.
		expect(defaultContext({ workspace: "workspace" }, false)).toBe("all");
		expect(defaultContext({ workspace: "workspace" }, true)).toBe("all");
		expect(defaultContext({ project: "pinned" }, true)).toBe("pinned");
		expect(defaultContext({ project: "pinned" }, false)).toBe("pinned");
		// Leaving `all` out is the same as before the setting, for either kind of document.
		const { doc } = board();
		expect(buildContext(doc, [], () => null, false, { all: false })).toEqual(buildContext(doc, [], () => null, false));
		expect(buildContext(doc, [], () => null, true, { all: true })).toEqual(buildContext(doc, [], () => null, true));
	});

	test("the whole workspace: every block of the canvases is listed, and only the pinned notes are given in full", () => {
		const { doc, pinned, loose, group, inside } = board();
		const built = buildContext(doc, [], (slug) => `repos/${slug}`, false, { all: true });
		expect([pinned, loose, group, inside].map(told(built))).toEqual([true, true, true, true]);
		expect(built.notes.map((n) => n.title)).toEqual(["House rules"]);
		// Nothing was selected: the message gets no chips.
		expect(built.refs).toEqual([]);
		const text = buildPrompt({ ...prompt, context: built, unselected: "all" });
		expect(text).toContain("<context>\nNothing was selected, so every block of the workspace's canvases is listed: Hannah's account is set to read the whole workspace.");
	});

	test("the whole workspace reads the other tabs too, each block once and named with its tab", () => {
		const { doc } = board();
		const other = board();
		const built = buildContext(doc, [], () => null, false, { all: true });
		const before = built.lines.length;
		// Without `all` another tab with nothing picked on it gives nothing.
		expect(buildContext(other.doc, [], () => null, false, { prefix: "sheets/sht_dev/", otherTab: "Dev" }).lines).toEqual([]);
		const more = buildContext(other.doc, [], () => null, false, { prefix: "sheets/sht_dev/", otherTab: "Dev", all: true });
		addContext(built, more, "sht_dev");
		expect(built.lines.length).toBe(before + 4);
		expect(built.lines).toContain(`- NOTE “Bulk select” — sheets/sht_dev/canvas/${other.loose}.md (on the tab “Dev”) [block ${other.loose}]`);
		addContext(built, more, "sht_dev");
		expect(built.lines.length).toBe(before + 4);
	});

	test("only pinned blocks in a project: the pinned ones linked to it, without those its page leaves out", () => {
		const { doc, pinned, loose, group, inside } = board();
		const built = buildContext(doc, [], () => null, true, { all: false });
		expect([pinned, loose, group, inside].map(told(built))).toEqual([true, false, false, false]);
		const text = buildPrompt({ ...prompt, container: { slug: "bulk-select", title: "Bulk select", status: "ready", instructions: "", spec: "# Bulk select" }, context: built, unselected: "pinned" });
		expect(text).toContain("<context>\nNothing was selected, so only the pinned blocks linked to this project are listed: Hannah's account is set to read those and the spec.");
		expect(text).not.toContain("everything linked to this project is listed");
		setExcludedPins(doc, [pinned]);
		const none = buildContext(doc, [], () => null, true, { all: false });
		expect(none.lines).toEqual([]);
		expect(buildPrompt({ ...prompt, container: { slug: "bulk-select", title: "Bulk select", status: "ready", instructions: "", spec: "# Bulk select" }, context: none, unselected: "pinned" })).toContain("no pinned block is linked to this project, so only the spec is given as context");
	});

	test("a selection wins over either setting", () => {
		const { doc, pinned, loose, group, inside } = board();
		for (const all of [true, false]) {
			const built = buildContext(doc, [loose], () => null, false, { all });
			expect([pinned, loose, group, inside].map(told(built))).toEqual([true, true, false, false]);
			expect(built.refs.map((ref) => ref.id)).toEqual([loose, pinned]);
		}
	});
});
