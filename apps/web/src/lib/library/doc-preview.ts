/**
 * The opening of a doc as a small picture of its page: its first blocks as plain text, each with what it is, so a card
 * draws headings, lists and boxes at a tenth of their size. Text only: nothing of the doc's Markdown becomes markup.
 */
export interface PreviewLine {
	kind: "heading" | "text" | "bullet" | "todo" | "quote" | "code";
	text: string;
	/** A to-do that is done. */
	done?: boolean;
}

/** Markdown's marks out of a line: links and pictures by their words, emphasis and code without theirs. */
function plain(text: string): string {
	return text
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/<[^>]+>/g, "")
		.replace(/(\*\*|__|~~|`)/g, "")
		.replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2")
		.replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
}

/** The first `max` blocks of `markdown`; a first heading that only repeats `title` is left out. */
export function previewLines(markdown: string, title = "", max = 9): PreviewLine[] {
	const out: PreviewLine[] = [];
	// Inside a fence: code, or a group of cards, whose lines read as any others.
	let fence: "code" | "cards" | null = null;
	// Lines of one paragraph are one block.
	let open = false;
	const add = (kind: PreviewLine["kind"], raw: string, more: Partial<PreviewLine> = {}) => {
		const text = kind === "code" ? raw.trimEnd() : plain(raw);
		if (text.trim()) out.push({ kind, text, ...more });
	};
	for (const line of markdown.split("\n")) {
		if (out.length > max) break;
		if (/^\s*(```|~~~)/.test(line)) {
			fence = fence ? null : /^\s*(```|~~~)\s*cards\b/.test(line) ? "cards" : "code";
			open = false;
			continue;
		}
		if (fence === "code") {
			add("code", line);
			continue;
		}
		const heading = /^#{1,6}\s+(.*)$/.exec(line);
		const todo = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
		const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
		const quote = /^\s*>\s?(.*)$/.exec(line);
		const was = open;
		open = false;
		if (!line.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line)) continue;
		if (heading) add("heading", heading[1]!);
		else if (todo) add("todo", todo[2]!, { done: todo[1] !== " " });
		else if (bullet) add("bullet", bullet[1]!);
		else if (quote) add("quote", quote[1]!);
		else {
			const text = line.includes("|") && /^\s*\|/.test(line) ? line.split("|").map((c) => c.trim()).filter(Boolean).join("  ") : line;
			const last = out.at(-1);
			if (was && last?.kind === "text") last.text = `${last.text} ${plain(text)}`;
			else add("text", text);
			open = true;
		}
	}
	if (out[0]?.kind === "heading" && out[0].text.toLowerCase() === title.trim().toLowerCase()) out.shift();
	return out.slice(0, max);
}

/** The first words of a doc on one line, for a list. */
export const previewText = (markdown: string, title = ""): string =>
	previewLines(markdown, title, 4)
		.filter((l) => l.kind !== "code")
		.map((l) => l.text)
		.join(" · ")
		.slice(0, 200);
