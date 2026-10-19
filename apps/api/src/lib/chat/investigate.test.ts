import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName } from "@yard/shared/canvas";
import { parseChatActions } from "@yard/shared/chat";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { addContext, buildContext, byTab } from "./context.ts";
import { continueInstructions, investigationName } from "./investigations.ts";
import { buildPrompt, type PromptInput } from "./prompt.ts";

const SHEET = "sht_0123456789abcdefghjkmnpqrs";
const base: Omit<PromptInput, "mode" | "message"> = { workspaceName: "Asset library", repos: [{ slug: "atlas", fullName: "northport/atlas", branch: "main" }], sheet: { name: "Why are webhooks lost", dir: `sheets/${SHEET}/` }, context: { refs: [], lines: [], notes: [], repos: [], empty: false }, attachments: [], history: [], sender: "Alex" };
const investigation = { sheetId: SHEET, name: "Why are webhooks lost", question: "Why are webhooks lost after a deploy?", repos: ["atlas"], followUp: false };

describe("what an investigation's agent is told", () => {
	test("the first turn: work in the tab's folder, read only, post the notes and the lines that prove them, lay out, end with next cards", () => {
		const prompt = buildPrompt({ ...base, mode: "investigate", investigation, message: investigation.question });
		expect(prompt).toStartWith("<!-- yard:mode=investigate -->");
		expect(prompt).toContain(`\`cd sheets/${SHEET}\` first`);
		expect(prompt).toContain(`A Markdown file you create in \`sheets/${SHEET}/canvas/\` becomes a note on this tab`);
		expect(prompt).toContain("> Why are webhooks lost after a deploy?");
		// Read only: no code changes, no project, no spec card.
		expect(prompt).toContain("Read only. You change no code");
		expect(prompt).toContain("do not offer a `spec` action");
		expect(prompt).not.toContain("# Handing work to a project");
		expect(prompt).not.toContain("# Setting up apps");
		// What it posts, in order.
		expect(prompt).toContain("on the tab already, as a repository block: `repos/atlas`");
		const order = ["`canvas/answer.md` (first line `# Answer`)", "`canvas/what-it-found.md` (first line `# What it found`)", "`yard-canvas extract <repo> <path> --lines <a>-<b>`", "`canvas/open-questions.md` (first line `# Open questions`): a `- [ ]` checklist", "`yard-canvas layout grid`"].map((part) => prompt.indexOf(part));
		expect(order.every((at) => at > 0)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		// The reply ends with `next` cards, which the chat's parser reads.
		expect(prompt).toContain('"kind": "next"');
		expect(prompt).toContain('"suggest" is how to go on: "work"');
		const example = prompt.slice(prompt.lastIndexOf("```json chat-actions"), prompt.indexOf("```", prompt.lastIndexOf("```json chat-actions") + 3) + 3);
		expect(parseChatActions(example)).toEqual([{ kind: "next", title: "Retry failed webhook deliveries", why: "Deliveries are sent once and never retried (sender.ts).", suggest: "work" }]);
		expect(prompt).not.toContain("This message is a follow-up");
		expect(prompt).toEndWith("<message>\nWhy are webhooks lost after a deploy?\n</message>");
	});

	test("a follow-up uses the same mode and adds to the same tab; several repositories and none are said", () => {
		const prompt = buildPrompt({ ...base, mode: "investigate", investigation: { ...investigation, repos: ["atlas", "web"], followUp: true }, history: [{ who: "Agent", text: "It is sent once." }], message: "And the retries?" });
		expect(prompt).toStartWith("<!-- yard:mode=investigate -->");
		expect(prompt).toContain("This message is a follow-up in the same investigation. Add to the same tab");
		expect(prompt).toContain("Do not start over and do not use another tab.");
		expect(prompt).toContain("as repository blocks: `repos/atlas`, `repos/web`");
		expect(prompt).toContain("if the question cannot be answered from them, say which other repository it needs as an open question and ask before reading it.");
		expect(prompt).not.toContain("read another repository under repos/");
		expect(prompt).toContain("<conversation>");
		const unnamed = buildPrompt({ ...base, mode: "investigate", investigation: { ...investigation, repos: [] }, message: "?" });
		expect(unnamed).toContain("No repository was named: read the repository the question names; if it names none, ask which one with a `chat-questions` block and stop.");
		expect(unnamed).not.toContain("read the repositories under repos/");
		// Any other workspace turn has no such section.
		expect(buildPrompt({ ...base, mode: "chat", message: "Hello" })).not.toContain("# Investigation");
	});

	test("the doc is named Investigate: and the question's first line, shortened at a word; going on names the suggestion, the person's words and the question", () => {
		expect(investigationName("Why are webhooks lost?\nSeen on Tuesday.")).toBe("Investigate: Why are webhooks lost?");
		const long = investigationName("Why does the thumbnail worker regenerate every single thumbnail after each deploy to production");
		expect(long.length).toBeLessThanOrEqual(62);
		expect(long).toBe("Investigate: Why does the thumbnail worker regenerate every…");
		expect(continueInstructions("Why are webhooks lost?", { suggestion: "Retry deliveries", text: "Three times at most." })).toBe("Retry deliveries\n\nThree times at most.\n\nThis follows the investigation “Why are webhooks lost?”. What it found is linked as context: the answer, the findings, the lines that prove them and the open questions.");
		expect(continueInstructions("Why are webhooks lost?", {})).toStartWith("Act on the investigation: Why are webhooks lost?\n\n");
	});
});

describe("context blocks of several tabs", () => {
	const note = (doc: Y.Doc, title: string, extra: Record<string, unknown> = {}) => {
		const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n\nAbout ${title}.\n`, "test");
		return block.id;
	};

	test("blocks are grouped by their tab; those of the tab the request is made on join its own", () => {
		expect(byTab(null, ["a"], [{ sheetId: null, blockId: "b" }, { sheetId: "sht_1", blockId: "c" }, { sheetId: "sht_1", blockId: "d" }, { sheetId: "sht_2", blockId: "e" }, { sheetId: null, blockId: "a" }])).toEqual({
			own: ["a", "b"],
			others: [
				{ sheetId: "sht_1", blockIds: ["c", "d"] },
				{ sheetId: "sht_2", blockIds: ["e"] },
			],
		});
		expect(byTab("sht_1", [], [{ sheetId: null, blockId: "b" }, { sheetId: "sht_1", blockId: "c" }])).toEqual({ own: ["c"], others: [{ sheetId: null, blockIds: ["b"] }] });
	});

	test("a block of another tab is read from that tab's document: its own path, its tab's name, its text; that tab's pins are not repeated", () => {
		const here = new Y.Doc();
		const mine = note(here, "Deploy checklist");
		const other = new Y.Doc();
		const theirs = note(other, "Thumbnail worker");
		const pinnedThere = note(other, "Dev rules", { pinned: true });
		const context = buildContext(here, [mine], (slug) => `repos/${slug}`);
		const more = buildContext(other, [theirs], (slug) => `repos/${slug}`, false, { prefix: "sheets/sht_1/", otherTab: "Dev" });
		expect(more.lines).toEqual([`- NOTE “Thumbnail worker” — sheets/sht_1/canvas/${theirs}.md (on the tab “Dev”) [block ${theirs}]`]);
		expect(more.lines.join("\n")).not.toContain(pinnedThere);
		addContext(context, more, "sht_1");
		expect(context.refs).toEqual([
			{ id: mine, type: "note", title: "Deploy checklist" },
			{ id: theirs, type: "note", title: "Thumbnail worker", sheetId: "sht_1" },
		]);
		expect(context.notes.map((n) => n.path)).toEqual([`canvas/${mine}.md`, `sheets/sht_1/canvas/${theirs}.md`]);
		// Added twice, it is listed once.
		addContext(context, more, "sht_1");
		expect(context.lines.filter((line) => line.includes(theirs))).toHaveLength(1);
	});

	test("a pin taken out of the request is left out, here and among the other tabs' pins, unless it was picked by hand", () => {
		const doc = new Y.Doc();
		const kept = note(doc, "House rules", { pinned: true });
		const left = note(doc, "Tone of voice", { pinned: true });
		const elsewherePin = addBlock(new Y.Doc(), { type: "note", x: 0, y: 0, title: "Dev rules", pinned: true });
		const elsewhere = [{ sheetId: "sht_1", sheet: "Dev", prefix: "sheets/sht_1/", pins: [{ block: elsewherePin, noteText: "# Dev rules\n", members: [] }] }];
		const told = (excludedPins: string[], picked: string[] = []) => buildContext(doc, picked, (slug) => `repos/${slug}`, false, { elsewhere, excludedPins }).lines.join("\n");
		expect(told([])).toContain(left);
		expect(told([])).toContain(elsewherePin.id);
		const without = told([left, elsewherePin.id]);
		expect(without).toContain(kept);
		expect(without).not.toContain(left);
		expect(without).not.toContain(elsewherePin.id);
		expect(told([left], [left])).toContain(left);
	});
});
