/**
 * What a spec block shows of its Markdown without opening it: the title, the first paragraph, the first picture and
 * how much it holds. Pure text work, shared by the block, the list views and the API.
 */

/** A picture on a line of its own: `![title](uploads/sketch.png)`. */
const IMAGE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
/** A checklist item: `- [ ] text`, `* [x] text`, `1. [ ] text`. */
const TODO = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+\S/;
const FENCE = /^\s*(```|~~~)/;

/** The lines of a document that are not inside a fenced code block. */
function proseLines(markdown: string): string[] {
	const out: string[] = [];
	let fenced = false;
	for (const line of markdown.split("\n")) {
		if (FENCE.test(line)) fenced = !fenced;
		else if (!fenced) out.push(line);
	}
	return out;
}

const decode = (address: string): string => {
	try {
		return address.split("/").map(decodeURIComponent).join("/");
	} catch {
		return address;
	}
};

/** The pictures of a spec, in order: paths inside the workspace (`uploads/…`), not web addresses. */
export function specImages(markdown: string): { path: string; title: string }[] {
	const out: { path: string; title: string }[] = [];
	for (const line of proseLines(markdown)) {
		for (const match of line.matchAll(IMAGE)) {
			const raw = decode(match[2]!);
			if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("/")) continue;
			// Notes live in `canvas/`: `../uploads/a.png` written from one means `uploads/a.png`.
			const path = raw.startsWith("../uploads/") ? raw.slice(3) : raw;
			if (path.split("/").some((part) => part === "" || part === "." || part === "..")) continue;
			out.push({ path, title: match[1] ?? "" });
		}
	}
	return out;
}

export interface SpecCounts {
	/** Checklist items, and how many of them are ticked. */
	criteria: number;
	done: number;
	images: number;
}

/** How many checklist items and pictures a spec holds. Items inside a fenced code block are examples, not criteria. */
export function specCounts(markdown: string): SpecCounts {
	let criteria = 0;
	let done = 0;
	for (const line of proseLines(markdown)) {
		const todo = TODO.exec(line);
		if (!todo) continue;
		criteria++;
		if (todo[1] !== " ") done++;
	}
	return { criteria, done, images: specImages(markdown).length };
}

const plain = (line: string): string =>
	line
		// A reference is called by its label: `[[block:blk_1]](Design rules)`.
		.replace(/\[\[[a-z]+:[^\]\n]*?\]\]\(([^)]*)\)/g, "$1")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[*_`~]/g, "")
		.trim();

export interface SpecSummary {
	title: string;
	/** The first paragraph of text under the title: not a heading, a list or a picture. */
	paragraph: string;
	image: { path: string; title: string } | null;
}

/** The title (first heading, else first line), the first paragraph after it and the first picture. */
export function specSummary(markdown: string): SpecSummary {
	const lines = proseLines(markdown);
	let title = "";
	let paragraph = "";
	let at = 0;
	for (; at < lines.length; at++) {
		if (!lines[at]!.trim()) continue;
		// The first line that holds anything is the title. An empty heading (`# `) is a title not written yet, not "no title line".
		title = plain(lines[at]!.replace(/^#{1,6}(?:\s+|$)/, "").replace(/^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")).slice(0, 200);
		at++;
		break;
	}
	const body: string[] = [];
	for (; at < lines.length; at++) {
		const line = lines[at]!;
		const structural = /^\s*(#{1,6}(\s|$)|[-*+]\s|\d+[.)]\s|>|\||-{3,}\s*$)/.test(line);
		const text = structural ? "" : plain(line);
		if (text) body.push(text);
		else if (body.length) break;
	}
	paragraph = body.join(" ").slice(0, 400);
	return { title, paragraph, image: specImages(markdown)[0] ?? null };
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "3 linked blocks, 4 criteria, 1 image": only what there is. Empty when the spec holds none of them. */
export function specCountLine(input: { links: number; criteria: number; images: number }): string {
	return [input.links ? count(input.links, "linked block", "linked blocks") : "", input.criteria ? count(input.criteria, "criterion", "criteria") : "", input.images ? count(input.images, "image", "images") : ""].filter(Boolean).join(", ");
}

/**
 * The blocks a spec is about: the other end of every connector that touches it. Connectors are one per pair of blocks
 * whichever way round they were drawn, so one drawn towards the spec counts as well.
 */
export function specLinks(edges: readonly { from: string; to: string }[], specId: string): string[] {
	return [...new Set(edges.flatMap((edge) => (edge.from === specId ? [edge.to] : edge.to === specId ? [edge.from] : [])))];
}
