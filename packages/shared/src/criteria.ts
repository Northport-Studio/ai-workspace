/**
 * Acceptance criteria as people and agents refer to them. A criterion is the text of a task-list item in spec.md;
 * `criterionKey` makes the Markdown source (`countCriteria` in the API), the rendered text in the spec pane and the
 * text an agent passes to `yard tests compare --for` compare equal.
 */

/** How much of a criterion identifies it: `countCriteria` keeps 200 characters, clipped with `…`. */
const KEY_CHARS = 150;

/**
 * A criterion's text without Markdown: references and links keep their label, code spans and emphasis lose their
 * markers, whitespace collapses. Only the start is kept, so a clipped copy matches the whole.
 */
export function criterionKey(text: string): string {
	return text
		.replace(/\[\[[a-z]+:[^\]]*\]\]\(([^)]*)\)/g, "$1")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/`+/g, "")
		.replace(/(\*\*|__)/g, "")
		.replace(/(^|[\s(])[*_](\S)/g, "$1$2")
		.replace(/(\S)[*_](?=$|[\s).,;:!?])/g, "$1")
		.replace(/…$/, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, KEY_CHARS)
		.trim();
}

/**
 * Ticks the first unticked criterion whose key matches, and drops the `Open:` sub-bullets under it. Returns null when
 * no unticked criterion matches (it was ticked, edited or removed meanwhile).
 */
export function tickCriterion(markdown: string, key: string): string | null {
	const lines = markdown.split("\n");
	let fence: string | null = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
			continue;
		}
		if (marker) {
			fence = marker;
			continue;
		}
		const item = /^(\s*)([-*+]) \[ \]\s*(.*)$/.exec(line);
		if (!item || criterionKey(item[3]!) !== key) continue;
		const indent = item[1]!.length;
		lines[i] = line.replace("[ ]", "[x]");
		// The reasons it was open go with it: indented `Open:` bullets (and their own continuation lines).
		let j = i + 1;
		while (j < lines.length) {
			const sub = /^(\s*)[-*+] (?:\*\*|__)?Open:/i.exec(lines[j]!);
			if (!sub || sub[1]!.length <= indent) break;
			const depth = sub[1]!.length;
			let end = j + 1;
			while (end < lines.length && lines[end]!.trim() && (/^\s*/.exec(lines[end]!)?.[0].length ?? 0) > depth && !/^\s*[-*+] /.test(lines[end]!)) end++;
			lines.splice(j, end - j);
		}
		return lines.join("\n");
	}
	return null;
}
