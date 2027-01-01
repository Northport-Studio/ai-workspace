import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { applyMarkdownToFragment } from "./markdown.ts";
import { activeMarks, AGENT_MARK_MS, clearAgentMark, markAgentEditing, overrideKey, peopleBySection, sectionAt, sectionsOf, softLock } from "./presence.ts";
import { copyFragment, liveDocIds, parseLiveDocId, ydocPage } from "./ydoc.ts";
import { fragmentToMarkdown } from "./markdown.ts";

const DOC = "doc_abc123";
const T0 = Date.parse("2026-12-30T10:00:00Z");

function page(markdown: string): Y.Doc {
	const doc = new Y.Doc();
	applyMarkdownToFragment(ydocPage(doc, DOC), markdown, "test");
	return doc;
}

describe("sections", () => {
	test("from heading to heading, the intro is the section \"\", repeats get a number", () => {
		const doc = page("Intro line\n\n# Launch plan\n\nShip it.\n\nMore.\n\n## Risks\n\nNone.\n\n## Risks\n\nStill none.\n");
		const sections = sectionsOf(ydocPage(doc, DOC));
		expect(sections.map((s) => [s.id, s.start, s.end])).toEqual([
			["", 0, 1],
			["launch-plan", 1, 4],
			["risks", 4, 6],
			["risks-2", 6, 8],
		]);
		expect(sectionAt(sections, 2)).toBe("launch-plan");
		expect(sectionAt(sections, 0)).toBe("");
		expect(sectionAt(sections, 99)).toBeNull();
	});

	test("a page that starts with a heading has no intro", () => {
		expect(sectionsOf(ydocPage(page("# One\n\nA.\n"), DOC)).map((s) => s.id)).toEqual(["one"]);
	});
});

describe("soft lock", () => {
	test("a mark locks its section only; the whole doc when it names none", () => {
		const doc = page("# A\n\nx\n");
		markAgentEditing(doc, "run_1", { agent: "Claude", section: "risks" }, T0);
		expect(softLock(doc, "risks", { now: T0 + 1000 })).toMatchObject({ locked: true, key: "run_1" });
		expect(softLock(doc, "launch-plan", { now: T0 + 1000 }).locked).toBe(false);
		markAgentEditing(doc, "run_2", { agent: "Codex", section: null }, T0 + 2000);
		expect(softLock(doc, "launch-plan", { now: T0 + 3000 })).toMatchObject({ locked: true, key: "run_2" });
	});

	test("a mark that was not renewed stops locking; a renewal keeps its start", () => {
		const doc = new Y.Doc();
		const first = markAgentEditing(doc, "run_1", { agent: "Claude", section: "a" }, T0);
		const renewed = markAgentEditing(doc, "run_1", { agent: "Claude", section: "a" }, T0 + 60_000);
		expect(renewed.since).toBe(first.since);
		expect(softLock(doc, "a", { now: T0 + 60_000 + AGENT_MARK_MS - 1 }).locked).toBe(true);
		expect(softLock(doc, "a", { now: T0 + 60_000 + AGENT_MARK_MS + 1 }).locked).toBe(false);
		expect(activeMarks(doc, T0 + 60_000 + AGENT_MARK_MS + 1)).toEqual([]);
	});

	test("going ahead lifts the lock for that mark; the agent starting again asks again", () => {
		const doc = new Y.Doc();
		const mark = markAgentEditing(doc, "run_1", { agent: "Claude", section: "a" }, T0);
		const overridden = new Set([overrideKey("run_1", mark)]);
		expect(softLock(doc, "a", { now: T0 + 1, overridden }).locked).toBe(false);
		// Moved to another section and back: a new start.
		markAgentEditing(doc, "run_1", { agent: "Claude", section: "b" }, T0 + 10);
		markAgentEditing(doc, "run_1", { agent: "Claude", section: "a" }, T0 + 20);
		expect(softLock(doc, "a", { now: T0 + 30, overridden }).locked).toBe(true);
	});

	test("done clears the mark and the expired ones", () => {
		const doc = new Y.Doc();
		markAgentEditing(doc, "old", { agent: "Claude", section: null }, T0 - 10 * AGENT_MARK_MS);
		markAgentEditing(doc, "run_1", { agent: "Claude", section: null }, T0);
		clearAgentMark(doc, "run_1", T0 + 1);
		expect([...doc.getMap("agents").keys()]).toEqual([]);
	});
});

describe("ids and pages", () => {
	test("live doc ids round-trip and refuse the main canvas and odd paths", () => {
		expect(parseLiveDocId(liveDocIds.doc("ws_1", DOC))).toEqual({ kind: "ydoc", workspaceId: "ws_1", id: DOC });
		expect(parseLiveDocId(liveDocIds.canvas("ws_1", ".yard/canvas/sketch.ycanvas"))).toEqual({ kind: "ycanvas", workspaceId: "ws_1", id: ".yard/canvas/sketch.ycanvas" });
		expect(parseLiveDocId(liveDocIds.canvas("ws_1", ".yard/items/KEY-1.item/canvas.ycanvas"))?.kind).toBe("ycanvas");
		expect(parseLiveDocId(liveDocIds.canvas("ws_1", ".yard/canvas/main.ycanvas"))).toBeNull();
		expect(parseLiveDocId(liveDocIds.canvas("ws_1", "../x/a.ycanvas"))).toBeNull();
		expect(parseLiveDocId("ydoc:ws_1:not-a-doc")).toBeNull();
		expect(parseLiveDocId("ws:ws_1")).toBeNull();
	});

	test("a page copies node by node", () => {
		const from = page("# Title\n\nSome **bold** and a [link](https://example.com).\n\n- one\n- two\n");
		const to = new Y.Doc();
		copyFragment(ydocPage(from, DOC), ydocPage(to, DOC));
		expect(fragmentToMarkdown(ydocPage(to, DOC))).toBe(fragmentToMarkdown(ydocPage(from, DOC)));
	});

	test("people by section from awareness", () => {
		const states = new Map<number, Record<string, unknown>>([
			[1, { user: { name: "Ana" }, where: { doc: DOC, section: "risks" } }],
			[2, { user: { name: "Bo" }, where: { doc: DOC, section: "risks" } }],
			[3, { user: { name: "Cy" }, where: { doc: "doc_other1", section: "risks" } }],
			[4, { user: { name: "Di" } }],
		]);
		expect([...peopleBySection(states, DOC)]).toEqual([["risks", ["Ana", "Bo"]]]);
	});
});

describe("any doc id", () => {
	test("canvas ids and live ids both parse, and go back", async () => {
		const { docIdOf, parseAnyDocId } = await import("./ydoc.ts");
		for (const id of ["ws:ws_1", "ctr:ws_1:site", `ydoc:ws_1:${DOC}`, "ycanvas:ws_1:.yard/canvas/sketch.ycanvas"]) expect(docIdOf(parseAnyDocId(id)!)).toBe(id);
		expect(parseAnyDocId("nope")).toBeNull();
	});
});
