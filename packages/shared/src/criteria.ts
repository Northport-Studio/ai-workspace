/**
 * Acceptance criteria as people and agents refer to them. A criterion is the text of a task-list item in spec.md;
 * `criterionKey` makes the Markdown source (`countCriteria` in the API), the rendered text in the spec pane and the
 * text an agent passes to `yard tests compare --for` compare equal.
 */

/** How much of a criterion identifies it: `countCriteria` keeps 200 characters, clipped with `…`. */
const KEY_CHARS = 150;

/**
 * A criterion's text without Markdown: references and links keep their label, code spans and emphasis lose their
 * markers, whitespace collapses, and its priority mark and trailing tags go (adding `(must)` keeps its key). Only the start is kept, so a clipped copy matches the whole.
 */
export function criterionKey(text: string): string {
	return stripCriterionMarks(text)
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

// ── Areas, priorities and tags ─────────────────────────────────────

/** How much a criterion matters: only open must-haves hold up the merge. */
export type CriterionPriority = "must" | "should" | "nice";
export const CRITERION_PRIORITIES: readonly CriterionPriority[] = ["must", "should", "nice"];

/** `(must)`, `(should)`, `(nice)` or `(nice to have)`, standing on its own. */
const PRIORITY_MARK = /(^|\s)\((must|should|nice(?: to have)?)\)(?=$|[\s.,;:!?])/gi;
/** `#word`: a letter first, so `#123` (an issue) is not a tag; never inside a word, so `…#L10` is not either. */
const TAG = /(^|\s)#([a-z][a-z0-9-]*)(?=$|[\s.,;:!?)])/gi;
/** The tags and priority marks a criterion ends with, after its text. */
const TRAILING_MARKS = /(?:\s+(?:#[a-z][a-z0-9-]*|\((?:must|should|nice(?: to have)?)\)))+[\s.]*$/i;

/**
 * A criterion's priority and tags, and its text without them. The priority is null when it has no mark (the spec
 * decides the default, `criteriaAreas`). Tags are read anywhere outside code spans, lowercase and once each; the text
 * loses the priority mark wherever it is and the tags only where they trail it, so a `#tag` inside a sentence still reads.
 */
export function criterionMeta(text: string): { text: string; priority: CriterionPriority | null; tags: string[] } {
	let priority: CriterionPriority | null = null;
	const tags: string[] = [];
	// Code spans are examples (`#[derive]`, `(must)` in a regex), not marks.
	const outside = text.replace(/`[^`]*`/g, (span) => " ".repeat(span.length));
	for (const match of outside.matchAll(PRIORITY_MARK)) if (!priority) priority = match[2]!.toLowerCase().startsWith("nice") ? "nice" : (match[2]!.toLowerCase() as CriterionPriority);
	for (const match of outside.matchAll(TAG)) {
		const tag = match[2]!.toLowerCase();
		if (!tags.includes(tag)) tags.push(tag);
	}
	return { text: stripCriterionMarks(text), priority, tags };
}

/** A criterion's text without its priority mark and its trailing tags. */
export function stripCriterionMarks(text: string): string {
	return text.replace(TRAILING_MARKS, "").replace(PRIORITY_MARK, "$1").replace(/\s+/g, " ").trim();
}

/** One task-list item of a spec, as `criteriaAreas` reads it. */
export interface CriterionArea {
	/** The `###` heading it sits under in `## Acceptance criteria`; null outside one. */
	area: string | null;
	priority: CriterionPriority;
	tags: string[];
	/** Its text without marks. */
	text: string;
	checked: boolean;
}

const ITEM = /^(\s*)[-*+] \[( |x|X)\]\s*(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;

/**
 * Every task-list item of a spec with its area, priority and tags, in the order `countCriteria` counts them (items in a
 * fenced code block are examples, not criteria). A spec where no item has a priority mark reads every item as a
 * must-have, so specs written before priorities hold up the merge as they did; once one has a mark, the others are `should`.
 */
export function criteriaAreas(markdown: string): CriterionArea[] {
	const items: (Omit<CriterionArea, "priority"> & { priority: CriterionPriority | null })[] = [];
	let fence: string | null = null;
	let inSection = false;
	let area: string | null = null;
	for (const line of markdown.split("\n")) {
		const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = null;
			continue;
		}
		if (marker) {
			fence = marker;
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			const level = heading[1]!.length;
			if (level <= 2) {
				inSection = level === 2 && /^acceptance criteria\b/i.test(heading[2]!.replace(/[*_`]/g, ""));
				area = null;
			} else if (level === 3 && inSection) area = heading[2]!.replace(/[*_`]/g, "").trim() || null;
			continue;
		}
		const item = ITEM.exec(line);
		if (!item) continue;
		const meta = criterionMeta(item[3]!.trim());
		items.push({ area: inSection ? area : null, priority: meta.priority, tags: meta.tags, text: meta.text, checked: item[2] !== " " });
	}
	const marked = items.some((item) => item.priority);
	return items.map((item) => ({ ...item, priority: item.priority ?? (marked ? "should" : "must") }));
}
