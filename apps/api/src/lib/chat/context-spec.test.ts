import { describe, expect, test } from "bun:test";
import { addBlock, connectBlocks, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { contextOf, one, told } from "./context-testing.ts";

/** A board with a spec with old connector rows to a note and a group, a loose note, and one inside the group. */
function board() {
	const doc = new Y.Doc();
	const note = (title: string, extra: Record<string, unknown> = {}) => {
		const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
		return block.id;
	};
	const linked = note("Folder sharing requests");
	const loose = note("Unrelated");
	const group = addBlock(doc, { type: "context", x: 0, y: 0, title: "UI rules" }).id;
	const inside = note("Tokens only", { parent: group });
	const spec = addBlock(doc, { type: "spec", x: 0, y: 0, title: "" }).id;
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(spec)), "# Add bulk select\n\nPeople select a batch.\n\n- [ ] Shift-click selects a range\n", "test");
	connectBlocks(doc, spec, linked);
	// Drawn towards the spec: one connector per pair, whichever way round.
	connectBlocks(doc, group, spec);
	return { doc, linked, loose, group, inside, spec };
}

describe("a spec block as chat context", () => {
	test("a selected spec gives its file; old connectors bring nothing along", async () => {
		const { doc, linked, loose, group, inside, spec } = board();
		const { context, plan } = await contextOf(one(doc), { picked: [spec] });
		const line = context.lines.find((l) => l.includes(`[block ${spec}]`))!;
		expect(line).toStartWith(`- SPEC “Add bulk select” [block ${spec}] — canvas/${spec}.md, .yard/canvas/${spec}.json; a spec draft (no project yet)`);
		expect(plan.files.map((f) => f.path)).toContain(`canvas/${spec}.md`);
		// Connectors stopped being read (Phase 9b), so a spec brings only itself: nothing drawn to it comes along.
		expect([linked, group, inside, loose].map(told(context.lines))).toEqual([false, false, false, false]);
		// The message names the spec.
		expect(context.refs).toEqual([{ id: spec, type: "spec", title: "Add bulk select" }]);
	});

	test("a spec with a project points at the project's spec.md", async () => {
		const { doc, spec } = board();
		doc.getMap("blocks").set(spec, { ...(doc.getMap("blocks").get(spec) as object), containerId: "ctr_1", slug: "add-bulk-select" });
		const { context } = await contextOf(one(doc), { picked: [spec] });
		const line = context.lines.find((l) => l.includes(`[block ${spec}]`))!;
		expect(line).toContain("add-bulk-select/spec.md");
		expect(line).toContain("spec.md in its directory is the current one");
	});

	test("a spec that is not selected or pinned brings nothing", async () => {
		const { doc, loose, spec, linked } = board();
		const { context } = await contextOf(one(doc), { picked: [loose] });
		expect(context.lines.some((l) => l.includes(spec) || l.includes(linked))).toBe(false);
	});
});
