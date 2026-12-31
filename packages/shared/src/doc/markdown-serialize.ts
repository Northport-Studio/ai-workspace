/** A doc node to Markdown: the serializer, tables, references and the fenced blocks. */
import type { Node as PmNode } from "@tiptap/pm/model";
import { MarkdownSerializer, type MarkdownSerializerState } from "prosemirror-markdown";
import { decisionsFence, decisionsOf } from "./decisions.ts";
import { schemaFence, schemaOf } from "./schema-block.ts";
import { viewBlockFence, viewBlockOf } from "./view-block.ts";
import { questionOf, readQuestion, writeQuestion } from "./question.ts";
import { CARD, encodePath, encodeUrl, md, writeReference } from "./markdown-references.ts";
import { blockMathSource, dollarEscapes, hrefs, inlineMathSource, mathLookahead } from "./math.ts";

/** How many lists of one family stand directly before the child at `index`. */
function listsBefore(parent: PmNode, index: number, family: (name: string) => boolean): number {
	let count = 0;
	for (let i = index - 1; i >= 0 && family(parent.child(i).type.name); i--) count++;
	return count;
}

/**
 * Two lists in a row read as one list unless the marker changes, so a list
 * right after another takes the other marker (`*` after `-`, `1)` after
 * `1.`). That keeps a to-do list apart from the bullets above it.
 */
const bullet = (parent: PmNode, index: number): string => (listsBefore(parent, index, (name) => name === "bulletList" || name === "taskList") % 2 ? "*" : "-");

const oneLine = (value: unknown): string => String(value ?? "").replace(/\s+/g, " ").trim();

/** A reference whose target is not allowed (it can only come from a document someone tampered with) is written as its label, as text. */
function writeReferenceNode(state: MarkdownSerializerState, node: PmNode): void {
	const form = writeReference(node.attrs);
	if (form) state.write(form);
	else state.text(oneLine(node.attrs.title) || "reference");
}

/** The pick a top-level paragraph is: all of it text under one `answered` mark, and nothing else marked. */
function answerOf(node: PmNode): ReturnType<typeof readQuestion> | null {
	if (node.childCount === 0) return null;
	const mark = node.firstChild!.marks.find((m) => m.type.name === "answered");
	let whole = !!mark;
	node.forEach((child) => {
		if (!child.isText || child.marks.length !== 1 || !mark || !child.marks[0]!.eq(mark)) whole = false;
	});
	const question = whole ? questionOf(mark!.attrs) : null;
	const answer = oneLine(node.textContent);
	if (!question || !answer) return null;
	const at = typeof mark!.attrs.at === "string" ? mark!.attrs.at : "";
	// Read back exactly as written, or not written this way at all.
	const written = { ...question, answer, ...(at ? { at } : {}) };
	return readQuestion(writeQuestion(written).split("\n").slice(1, -1).join("\n")) ? written : null;
}

/** What the serializer has written so far. The field is there at run time and documented, but not in the published types. */
const outOf = (state: MarkdownSerializerState): { out: string } => state as unknown as { out: string };

/** One cell as it stands between two pipes: its text on one line, with every `|` escaped. */
function cellText(state: MarkdownSerializerState, cell: PmNode): string {
	const buffer = outOf(state);
	const held = buffer.out;
	// Not blank, so nothing is escaped or indented as the start of a line would be.
	buffer.out = "|";
	let first = true;
	cell.forEach((child) => {
		if (!first) buffer.out += " ";
		first = false;
		if (child.isTextblock) state.renderInline(child);
		else state.text(child.textContent);
	});
	const text = buffer.out.slice(1);
	buffer.out = held;
	return text.replace(/\\?\n/g, " ").replace(/\|/g, "\\|").trim();
}

const DELIMITER: Record<string, string> = { left: ":--", center: ":-:", right: "--:" };

/** Lines as a `text` code block, its fence longer than any run of backticks in them. */
function textFence(lines: string): string {
	const longest = Math.max(2, ...[...lines.matchAll(/`+/g)].map((m) => m[0].length));
	const fence = "`".repeat(longest + 1);
	return `${fence}text\n${lines.replace(/\n*$/, "\n")}${fence}`;
}

/**
 * A GFM pipe table. The first row is the header whatever its cells are, and
 * every row has as many cells as the widest: a merged cell is written once
 * and the cells it covered are empty.
 */
function writeTable(state: MarkdownSerializerState, node: PmNode): void {
	// What closes the block before goes out first: a cell is rendered into a buffer of its own.
	state.write("");
	const lead = outOf(state).out;
	const rows: string[][] = [];
	const aligns: (string | null)[] = [];
	node.forEach((row, _offset, index) => {
		const cells: string[] = [];
		row.forEach((cell) => {
			if (index === 0) aligns.push(typeof cell.attrs.align === "string" ? cell.attrs.align : null);
			cells.push(cellText(state, cell));
			for (let i = 1; i < (Number(cell.attrs.colspan) || 1); i++) {
				cells.push("");
				if (index === 0) aligns.push(null);
			}
		});
		rows.push(cells);
	});
	const width = Math.max(1, ...rows.map((cells) => cells.length));
	const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
	// `write("")` has already put the indent of the first line.
	outOf(state).out = lead;
	rows.forEach((cells, index) => {
		state.write(line(cells));
		state.ensureNewLine();
		if (index === 0) {
			state.write(line(Array.from({ length: width }, (_, i) => DELIMITER[aligns[i] ?? ""] ?? "---")));
			state.ensureNewLine();
		}
	});
	state.closeBlock(node);
}

/**
 * Whether a link can be written as the bare address it shows: its text is
 * the address and reading that text back, with what stands beside it, gives
 * exactly this link. Anything else is written `[text](address)`.
 */
function isBareLink(state: MarkdownSerializerState, href: unknown, parent: PmNode, index: number): boolean {
	const node = index < parent.childCount ? parent.child(index) : null;
	if (typeof href !== "string" || !node?.isText || node.text !== href || node.marks.length !== 1 || state.esc(href) !== href) return false;
	const before = index > 0 ? parent.child(index - 1) : null;
	const after = index + 1 < parent.childCount ? parent.child(index + 1) : null;
	// Text beside it without marks of its own is read together with it.
	const lead = before?.isText && before.marks.length === 0 ? before.text! : "";
	const tail = after?.isText && after.marks.length === 0 ? after.text! : "";
	if (state.esc(tail.slice(0, 1)) !== tail.slice(0, 1)) return false;
	return (md.linkify.match(lead + href + tail) ?? []).some((found) => found.index === lead.length && found.lastIndex === lead.length + href.length && found.url === href);
}
/**
 * Text is written so that it reads back as the same text with the same
 * links. An address that is not a link in the document (someone took the
 * link off, or it is part of something refused) gets one backslash, which
 * keeps it from being read as a bare link: `https:\//example.com`.
 */
function writeText(state: MarkdownSerializerState, node: PmNode, parent: PmNode, index: number): void {
	const text = node.text ?? "";
	const found = node.marks.some((mark) => mark.type.name === "link") ? null : md.linkify.match(text);
	const escapes = new Set<number>();
	for (const match of found ?? []) {
		const mark = match.schema === "mailto:" ? ":" : "/";
		const at = text.indexOf(mark, match.index);
		if (at >= match.index && at < match.lastIndex) escapes.add(at);
	}
	// Code is literal; elsewhere a `$` that could be read as math is escaped (`math.ts`).
	const code = node.marks.some((mark) => mark.type.name === "code");
	if (!code) for (const at of dollarEscapes(text, hrefs(node) + mathLookahead(parent, index, lookaheadOf))) escapes.add(at);
	let from = 0;
	// A digit right after inline math would keep its closing dollar from closing: it is written as a character reference.
	if (!code && index > 0 && parent.child(index - 1).type.name === "mathInline" && /^\d/.test(text)) {
		state.write(`&#${text.charCodeAt(0)};`);
		from = 1;
	}
	for (const at of [...escapes].sort((a, b) => a - b)) {
		if (at < from) continue;
		state.text(text.slice(from, at));
		state.write("\\");
		from = at;
	}
	state.text(text.slice(from));
}

/** The Markdown a leaf in a line is written as, for `mathLookahead`: only references write anything with a `$` in it. */
const lookaheadOf = (node: PmNode): string => (node.type.name === "mention" ? (writeReference(node.attrs) ?? "") : "");

/** Set between a link's opening and its closing. */
let bareLink = false;

const serializer = new MarkdownSerializer(
	{
		blockquote: (state, node) => state.wrapBlock("> ", null, node, () => state.renderContent(node)),
		callout: (state, node) =>
			state.wrapBlock("> ", `> [!${String(node.attrs.tone ?? "note").toUpperCase()}]\n`, node, () => state.renderContent(node)),
		codeBlock: (state, node) => {
			state.write(`\`\`\`${(node.attrs.language as string | null) ?? ""}\n`);
			state.text(node.textContent, false);
			state.ensureNewLine();
			state.write("```");
			state.closeBlock(node);
		},
		heading: (state, node) => {
			state.write(`${"#".repeat(node.attrs.level as number)} `);
			state.renderInline(node);
			state.closeBlock(node);
		},
		horizontalRule: (state, node) => {
			state.write("---");
			state.closeBlock(node);
		},
		table: writeTable,
		// Only ever written by `writeTable`; here for a row or a cell that is serialized on its own.
		tableRow: (state, node) => state.renderContent(node),
		tableHeader: (state, node) => state.renderContent(node),
		tableCell: (state, node) => state.renderContent(node),
		noteImage: (state, node) => {
			state.write(`![${state.esc(oneLine(node.attrs.title))}](${encodePath(String(node.attrs.path ?? ""))})`);
			state.closeBlock(node);
		},
		noteFile: (state, node) => {
			const size = node.attrs.size as unknown;
			state.write(`[${state.esc(oneLine(node.attrs.title))}](${encodePath(String(node.attrs.path ?? ""))}${typeof size === "number" && Number.isSafeInteger(size) && size >= 0 ? ` "${size} bytes"` : ""})`);
			state.closeBlock(node);
		},
		noteLink: (state, node) => {
			state.write(`[${state.esc(oneLine(node.attrs.title))}](${encodeUrl(String(node.attrs.url ?? ""))} "${CARD}")`);
			state.closeBlock(node);
		},
		reference: (state, node) => {
			writeReferenceNode(state, node);
			state.closeBlock(node);
		},
		mention: (state, node) => writeReferenceNode(state, node),
		cards: (state, node) => {
			state.write("```cards\n");
			node.forEach((child) => {
				const form = writeReference(child.attrs);
				if (form && child.attrs.kind === "block") state.write(`${form}\n`);
			});
			state.write("```");
			state.closeBlock(node);
		},
		refgroup: (state, node) => {
			state.write("```refs\n");
			node.forEach((child) => {
				const form = writeReference(child.attrs);
				if (form) state.write(`${form}\n`);
			});
			state.write("```");
			state.closeBlock(node);
		},
		bulletList: (state, node, parent, index) => {
			const mark = bullet(parent, index);
			state.renderList(node, "  ", () => `${mark} `);
		},
		orderedList: (state, node, parent, index) => {
			const start = (node.attrs.start as number) || 1;
			const dot = listsBefore(parent, index, (name) => name === "orderedList") % 2 ? ")" : ".";
			state.renderList(node, "   ", (i) => `${start + i}${dot} `);
		},
		listItem: (state, node) => state.renderContent(node),
		taskList: (state, node, parent, index) => {
			const mark = bullet(parent, index);
			state.renderList(node, "  ", (i) => `${mark} [${node.child(i).attrs.checked ? "x" : " "}] `);
		},
		taskItem: (state, node) => state.renderContent(node),
		paragraph: (state, node, parent) => {
			const answered = parent.type.name === "doc" ? answerOf(node) : null;
			if (answered) state.write(writeQuestion(answered));
			else state.renderInline(node);
			state.closeBlock(node);
		},
		question: (state, node) => {
			const question = questionOf(node.attrs);
			// A question someone tampered with is kept as its words.
			if (question) state.write(writeQuestion(question));
			else state.text(oneLine(node.attrs.question) || "question");
			state.closeBlock(node);
		},
		decisions: (state, node) => {
			const rows = decisionsOf(node.attrs);
			// Rows someone tampered with are kept, as a code block of their lines.
			state.write(rows ? decisionsFence(rows) : textFence(String(node.attrs.rows ?? "")));
			state.closeBlock(node);
		},
		schemaBlock: (state, node) => {
			const tables = schemaOf(node.attrs);
			// Tables someone tampered with are kept, as a code block of their lines.
			state.write(tables ? schemaFence(tables) : textFence(String(node.attrs.tables ?? "")));
			state.closeBlock(node);
		},
		viewBlock: (state, node) => {
			const block = viewBlockOf(node.attrs);
			// A block someone tampered with is kept, as a code block of its label.
			state.write(block ? viewBlockFence(block) : textFence(String(node.attrs.label || node.attrs.view || node.attrs.entity || "")));
			state.closeBlock(node);
		},
		mathInline: (state, node) => state.write(inlineMathSource(String(node.attrs.latex ?? ""))),
		mathBlock: (state, node) => {
			// Line by line, so a block inside a list or a quote keeps its indent.
			state.text(blockMathSource(String(node.attrs.latex ?? "")), false);
			state.closeBlock(node);
		},
		hardBreak: (state: MarkdownSerializerState, node, parent, index) => {
			for (let i = index + 1; i < parent.childCount; i++) {
				if (parent.child(i).type !== node.type) {
					state.write("\\\n");
					return;
				}
			}
		},
		text: writeText,
	},
	{
		italic: { open: "*", close: "*", mixable: true, expelEnclosingWhitespace: true },
		bold: { open: "**", close: "**", mixable: true, expelEnclosingWhitespace: true },
		strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
		// Markdown has no underline: see `schema.ts`.
		underline: { open: "", close: "" },
		// Written as its question fence when it marks a whole paragraph (`answerOf`); anywhere else the text is all there is.
		answered: { open: "", close: "" },
		code: { open: "`", close: "`", escape: false },
		link: {
			open: (state, mark, parent, index) => {
				bareLink = isBareLink(state, mark.attrs.href, parent, index);
				return bareLink ? "" : "[";
			},
			close: (_state, mark) => {
				const bare = bareLink;
				bareLink = false;
				return bare ? "" : `](${(mark.attrs.href as string).replace(/[()"]/g, "\\$&")})`;
			},
			mixable: true,
		},
	},
);

export function nodeToMarkdown(node: PmNode): string {
	const out = serializer.serialize(node, { tightLists: true }).trimEnd();
	return out ? `${out}\n` : "";
}
