/**
 * The doc an investigation answers in: the question as a quote, then the sections its agent fills. What counts as an
 * answer is read back from the page's Markdown, so a person's edit counts the same as the agent's.
 */

/** The sections of an investigation's doc, in order. The first is the one that has to be filled. */
export const INVESTIGATION_SECTIONS = ["Answer", "What it found", "Open questions"] as const;

/** The page a new investigation's doc starts with. */
export function investigationPage(question: string): string {
	// Each line of the question a paragraph of the quote, as the doc keeps it (lines of one paragraph would be joined).
	const quote = question
		.trim()
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => `> ${line}`)
		.join("\n>\n");
	return `${quote}\n\n${INVESTIGATION_SECTIONS.map((title) => `## ${title}\n`).join("\n")}`;
}

/**
 * The text of a section of a page, by its heading (any level, ignoring case), up to the next heading of its level or
 * higher; "" when there is no such section. Blank lines at either end are dropped.
 */
export function sectionOf(markdown: string, title: string): string {
	const lines = markdown.replace(/\r\n/g, "\n").split("\n");
	const want = title.trim().toLowerCase();
	let fence = false;
	let start = -1;
	let level = 0;
	const out: string[] = [];
	for (const line of lines) {
		if (/^\s*(```|~~~)/.test(line)) fence = !fence;
		const heading = fence ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
		if (start < 0) {
			if (heading && heading[2]!.trim().toLowerCase() === want) {
				start = out.length;
				level = heading[1]!.length;
			}
			continue;
		}
		if (heading && heading[1]!.length <= level) break;
		out.push(line);
	}
	return out.join("\n").trim();
}

/** What the agent answered: the Answer section's text, without comments; "" when it is empty. */
export const answerOf = (markdown: string): string =>
	sectionOf(markdown, INVESTIGATION_SECTIONS[0])
		.replace(/<!--[\s\S]*?-->/g, "")
		.trim();

/** The first lines of an answer, for a list: plain text, at most `max` characters, cut at a word. */
export function answerExcerpt(answer: string, max = 280): string {
	const text = answer
		.replace(/\[\[[a-z]+:[^\]]*\]\]\(([^)]*)\)/g, "$1")
		.replace(/[*_`>#]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (text.length <= max) return text;
	const cut = text.slice(0, max - 1);
	const at = cut.lastIndexOf(" ");
	return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.!?-]+$/, "")}…`;
}

/** The canvases a page embeds (`[[canvas:<sheet id>]]`), each once, in order. */
export function canvasIdsOf(markdown: string): string[] {
	return [...new Set([...markdown.matchAll(/\[\[canvas:([A-Za-z0-9_-]{1,128})\]\]/g)].map((m) => m[1]!))];
}
