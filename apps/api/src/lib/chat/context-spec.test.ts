import { describe, expect, test } from "bun:test";
import { addBlock, connectBlocks, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { buildContext } from "./context.ts";

/** A board with a spec about a note and a group, a note that is not linked, and one inside the group. */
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
	test("a selected spec gives its text and the blocks it is about, with what is inside a linked group", () => {
		const { doc, linked, loose, group, inside, spec } = board();
		const built = buildContext(doc, [spec], (slug) => `repos/${slug}`);
		const line = built.lines.find((l) => l.includes(`[block ${spec}]`))!;
		expect(line).toStartWith("- SPEC “Add bulk select”");
		expect(line).toContain(`canvas/${spec}.md (a draft: no project yet)`);
		expect(line).toContain(`[block ${linked}]`);
		expect(line).toContain(`[block ${group}]`);
		// Its text is inlined like a note's.
		expect(built.notes.find((n) => n.path === `canvas/${spec}.md`)?.text).toContain("- [ ] Shift-click selects a range");
		// The linked blocks are part of the context too; what is not linked is not.
		const listed = (id: string) => built.lines.some((l) => l.includes(`[block ${id}]`) && !l.includes("SPEC"));
		expect([listed(linked), listed(group), listed(inside), listed(loose)]).toEqual([true, true, true, false]);
		// The message names the spec and what it brought along.
		expect(built.refs.map((ref) => ref.id).sort()).toEqual([spec, linked, group].sort());
		expect(built.refs.find((ref) => ref.id === spec)).toEqual({ id: spec, type: "spec", title: "Add bulk select" });
	});

	test("a spec with a project points at the project's spec.md", () => {
		const { doc, spec } = board();
		doc.getMap("blocks").set(spec, { ...(doc.getMap("blocks").get(spec) as object), containerId: "ctr_1", slug: "add-bulk-select" });
		const line = buildContext(doc, [spec], () => null).lines.find((l) => l.includes(`[block ${spec}]`))!;
		expect(line).toContain("its project is ~/add-bulk-select/ (the spec is spec.md there");
	});

	test("a spec that is not selected or pinned brings nothing", () => {
		const { doc, loose, spec, linked } = board();
		const built = buildContext(doc, [loose], () => null);
		expect(built.lines.some((l) => l.includes(spec) || l.includes(linked))).toBe(false);
	});
});
