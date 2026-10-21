/**
 * A document as lines of plain text, for places that show a note without an
 * editor: the static canvas copy of a note that is open for writing, tiles
 * and titles. One walk over the same structure `blocksOf` reads, so a list
 * item keeps its number and its depth, and a quote, a code block, a divider
 * and a table row stay what they are.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { isList } from "./blocks.ts";
import { baseName, referenceLabel } from "./schema.ts";
import { schemaOf } from "./schema-block.ts";

export interface DocLine {
	/** `h` heading, `p` paragraph, `li` bullet, `ol` numbered item, `todo`, `quote`, `code` (a whole block, with its line breaks), `rule` divider, `row` of a table. */
	kind: "h" | "p" | "li" | "ol" | "todo" | "quote" | "code" | "rule" | "row";
	text: string;
	/** To-dos only. */
	done?: boolean;
	/** Numbered items only: the number it shows, counted from the list's start. */
	number?: number;
	/** Inside a list: 0 for an item of a list of the document itself, 1 for one nested under it. Text that continues an item has the item's depth. */
	depth?: number;
	/** Table rows only: the text of each cell. */
	cells?: string[];
	/** Table rows only: the header row. */
	header?: boolean;
}

/** The text of a block on one line; a mention reads as its label. */
const inlineText = (node: PmNode): string =>
	node
		.textBetween(0, node.content.size, " ", (leaf) => (leaf.type.name === "mention" ? referenceLabel(leaf.attrs) : " "))
		.replace(/\s+/g, " ")
		.trim();

function attachmentText(node: PmNode): string | null {
	switch (node.type.name) {
		case "noteImage":
		case "noteFile":
			return String(node.attrs.title || baseName(String(node.attrs.path ?? "")));
		case "noteLink":
			return String(node.attrs.title || node.attrs.url || "");
		case "reference":
			return referenceLabel(node.attrs);
		default:
			return null;
	}
}

const ITEM_KIND: Record<string, "li" | "ol" | "todo"> = { bulletList: "li", orderedList: "ol", taskList: "todo" };

/** Every line of a document, in order. Empty paragraphs are left out. */
export function docLines(doc: PmNode): DocLine[] {
	const out: DocLine[] = [];
	const push = (line: DocLine, depth: number | undefined) => out.push(depth === undefined ? line : { ...line, depth });

	const block = (node: PmNode, depth: number | undefined, quoted: boolean): void => {
		const name = node.type.name;
		if (isList(node)) {
			list(node, depth === undefined ? 0 : depth + 1);
		} else if (name === "heading") {
			const text = inlineText(node);
			if (text) push({ kind: quoted ? "quote" : "h", text }, depth);
		} else if (name === "blockquote") {
			node.forEach((child) => block(child, depth, true));
		} else if (name === "codeBlock") {
			const text = node.textContent.replace(/\s+$/, "");
			if (text) push({ kind: "code", text }, depth);
		} else if (name === "horizontalRule") {
			push({ kind: "rule", text: "" }, depth);
		} else if (name === "table") {
			node.forEach((row, _offset, index) => {
				const cells: string[] = [];
				row.forEach((cell) => cells.push(inlineText(cell)));
				push({ kind: "row", text: cells.filter(Boolean).join(" · "), cells, ...(index === 0 ? { header: true } : {}) }, depth);
			});
		} else if (name === "schemaBlock") {
			// Each table as a header row of its name, then a row per field.
			for (const table of schemaOf(node.attrs) ?? []) {
				push({ kind: "row", text: [table.name, table.note].filter(Boolean).join(" · "), cells: [table.name, table.note], header: true }, depth);
				for (const field of table.fields) {
					const cells = [field.name, field.type, field.constraints, field.note];
					push({ kind: "row", text: cells.filter(Boolean).join(" · "), cells }, depth);
				}
			}
		} else {
			const text = attachmentText(node) ?? inlineText(node);
			if (text) push({ kind: quoted ? "quote" : "p", text }, depth);
		}
	};

	const list = (node: PmNode, depth: number): void => {
		const kind = ITEM_KIND[node.type.name] ?? "li";
		const start = Number(node.attrs.start) || 1;
		node.forEach((item, _offset, index) => {
			const first = item.firstChild;
			const lead = first?.isTextblock && !first.type.spec.code ? first : null;
			out.push({
				kind,
				text: lead ? inlineText(lead) : "",
				depth,
				...(kind === "ol" ? { number: start + index } : {}),
				...(kind === "todo" ? { done: item.attrs.checked === true } : {}),
			});
			// What else an item holds (more text, a nested list) stands under it.
			item.forEach((child) => {
				if (child !== lead) block(child, depth, false);
			});
		});
	};

	doc.forEach((node) => block(node, undefined, false));
	return out;
}

/** The lines as plain text, for tiles and titles: dividers and empty lines left out, a code block as its own lines. */
export function docText(doc: PmNode): string[] {
	return docLines(doc)
		.flatMap((line) => (line.kind === "code" ? line.text.split("\n").map((text) => text.trim()) : [line.text]))
		.filter(Boolean);
}
