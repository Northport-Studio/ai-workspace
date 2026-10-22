import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName, readSettings, setExcludedPins } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { contextOf, one, told } from "./context-testing.ts";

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

const has = async (doc: Y.Doc, picked: string[] = [], linked = true) => told((await contextOf(one(doc), { picked, project: linked })).context.lines);

describe("a project leaves out pinned blocks", () => {
	test("everything in the project's document is context until something is left out", async () => {
		const { doc, linked, rules, voice, group, inside } = project();
		expect([linked, rules, voice, group, inside].map(await has(doc))).toEqual([true, true, true, true, true]);
	});

	test("a pinned block that is left out is not told to the agent, nor what is inside a group that is left out", async () => {
		const { doc, linked, rules, voice, group, inside } = project();
		setExcludedPins(doc, [voice, group]);
		expect([linked, rules, voice, group, inside].map(await has(doc))).toEqual([true, true, false, false, false]);
		// Including it again brings it back.
		setExcludedPins(doc, [group]);
		expect((await has(doc))(voice)).toBe(true);
	});

	test("only pinned blocks can be left out, and one picked by hand for a message is still told", async () => {
		const { doc, linked, voice } = project();
		setExcludedPins(doc, [linked, voice]);
		expect((await has(doc))(linked)).toBe(true);
		expect((await has(doc, [voice]))(voice)).toBe(true);
	});

	test("a board ignores the setting: pins there are left out by unpinning", async () => {
		const { doc, voice } = project();
		setExcludedPins(doc, [voice]);
		expect((await has(doc, [], false))(voice)).toBe(true);
	});

	test("the setting is one value of the document's settings, empty until it is set", () => {
		const { doc, voice } = project();
		expect(readSettings(doc)).toEqual({ layout: "free", excludedPins: [] });
		setExcludedPins(doc, [voice, voice]);
		expect(readSettings(doc).excludedPins).toEqual([voice]);
	});
});
