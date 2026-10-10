import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName, readSettings, setExcludedPins } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { buildContext } from "./context.ts";

/** A project's document: one linked note, two notes that came from Pinned, and a pinned group with a note inside. */
function project() {
	const doc = new Y.Doc();
	const note = (title: string, extra: Record<string, unknown> = {}) => {
		const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
		return block.id;
	};
	const linked = note("Bulk select");
	const rules = note("UI rules", { pinned: true });
	const voice = note("Tone of voice", { pinned: true });
	const group = addBlock(doc, { type: "context", x: 0, y: 0, title: "House style", pinned: true }).id;
	const inside = note("Tokens only", { parent: group });
	return { doc, linked, rules, voice, group, inside };
}

const told = (doc: Y.Doc, selected: string[] = [], linked = true) => {
	const built = buildContext(doc, selected, () => null, linked);
	return (id: string) => built.lines.some((line) => line.includes(`[block ${id}]`));
};

describe("a project leaves out pinned blocks", () => {
	test("everything in the project's document is context until something is left out", () => {
		const { doc, linked, rules, voice, group, inside } = project();
		const has = told(doc);
		expect([linked, rules, voice, group, inside].map(has)).toEqual([true, true, true, true, true]);
	});

	test("a pinned block that is left out is not told to the agent, nor what is inside a group that is left out", () => {
		const { doc, linked, rules, voice, group, inside } = project();
		setExcludedPins(doc, [voice, group]);
		const has = told(doc);
		expect([linked, rules, voice, group, inside].map(has)).toEqual([true, true, false, false, false]);
		// Its text is not inlined either.
		expect(buildContext(doc, [], () => null, true).notes.map((n) => n.title)).not.toContain("Tone of voice");
		// Including it again brings it back.
		setExcludedPins(doc, [group]);
		expect(told(doc)(voice)).toBe(true);
	});

	test("only pinned blocks can be left out, and one picked by hand for a message is still told", () => {
		const { doc, linked, voice } = project();
		setExcludedPins(doc, [linked, voice]);
		expect(told(doc)(linked)).toBe(true);
		expect(told(doc, [voice])(voice)).toBe(true);
	});

	test("a board ignores the setting: pins there are left out by unpinning", () => {
		const { doc, voice } = project();
		setExcludedPins(doc, [voice]);
		expect(told(doc, [], false)(voice)).toBe(true);
	});

	test("the setting is one value of the document's settings, empty until it is set", () => {
		const { doc, voice } = project();
		expect(readSettings(doc)).toEqual({ layout: "free", excludedPins: [] });
		setExcludedPins(doc, [voice, voice]);
		expect(readSettings(doc).excludedPins).toEqual([voice]);
	});
});
