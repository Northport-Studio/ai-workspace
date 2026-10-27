/*
 * Ticking and unticking a spec's acceptance criteria in its markdown. The items are the spec's task-list items,
 * numbered from 1 in the order `countCriteria()` counts them (those in a fenced code block are not items).
 * Plain functions: the API applies the result to the spec's fragment (`applyMarkdownToFragment`), which changes
 * only what differs.
 */

import { criteriaAreas, type CriterionPriority, stripCriterionMarks } from "@yard/shared";

/**
 * One task-list item of a spec: where it is, how deep, whether it is ticked, its text (without its priority mark and
 * trailing tags, so a tick stored by text survives changing them), and its priority, area and tags.
 */
export interface CriterionLine {
	/** 1-based, as `yard criteria` numbers them. */
	index: number;
	line: number;
	indent: number;
	checked: boolean;
	text: string;
	/** The `Open: …` sub-bullet under an unticked item, when there is one. */
	reason: string | null;
	priority: CriterionPriority;
	area: string | null;
	tags: string[];
}

const ITEM = /^(\s*)([-*+]) \[( |x|X)\]\s*(.*)$/;
const OPEN_LINE = /^(\s*)[-*+] (?:\*\*|__)?Open:/i;

/** The spec's task-list items, outside fenced code blocks. */
export function criteriaLines(spec: string): CriterionLine[] {
	const items: CriterionLine[] = [];
	let fence: string | null = null;
	spec.split("\n").forEach((line, at) => {
		const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = null;
			return;
		}
		if (marker) {
			fence = marker;
			return;
		}
		const item = ITEM.exec(line);
		if (item) items.push({ index: items.length + 1, line: at, indent: item[1]!.length, checked: item[3] !== " ", text: stripCriterionMarks(item[4]!.trim()), reason: null, priority: "must", area: null, tags: [] });
	});
	// The same items in the same order: what each one's area and priority are.
	criteriaAreas(spec).forEach((meta, i) => {
		const item = items[i];
		if (item) Object.assign(item, { priority: meta.priority, area: meta.area, tags: meta.tags });
	});
	const lines = spec.split("\n");
	for (const item of items) {
		if (item.checked) continue;
		const [from, to] = bodyOf(lines, item);
		const open = lines.slice(from, to).find((line) => OPEN_LINE.test(line));
		if (open) item.reason = open.replace(/^\s*[-*+] (?:\*\*|__)?Open:(?:\*\*|__)?\s*/i, "").trim() || null;
	}
	return items;
}

/**
 * The stored ticks to tick again in a spec: those nobody revoked (a person unticking one revokes it) whose
 * criterion is in the spec and unticked.
 */
export function ticksToReapply(ticks: { text: string; revokedAt: Date | null }[], spec: string): string[] {
	const unticked = new Set(criteriaLines(spec).filter((item) => !item.checked).map((item) => item.text));
	return [...new Set(ticks.filter((tick) => !tick.revokedAt && unticked.has(tick.text)).map((tick) => tick.text))];
}

/**
 * The lines under an item that are its own (deeper indented, blank lines between them included), up to the next
 * item at any depth: a nested item's reason is that item's. As [from, to).
 */
function bodyOf(lines: string[], item: CriterionLine): [number, number] {
	let end = item.line + 1;
	let last = item.line + 1;
	while (end < lines.length) {
		const text = lines[end]!;
		if (text.trim()) {
			if ((/^\s*/.exec(text)?.[0].length ?? 0) <= item.indent || ITEM.test(text)) break;
			last = end + 1;
		}
		end++;
	}
	return [item.line + 1, last];
}

/**
 * Ticks (`checked`) or unticks item `index` of a spec. Ticking drops its `Open:` sub-bullets; unticking with a
 * reason sets its `Open:` sub-bullet (replacing one that is there). Null when there is no such item.
 */
export function setCriterion(spec: string, index: number, change: { checked: true } | { checked: false; reason?: string }): { markdown: string; item: CriterionLine } | null {
	const item = criteriaLines(spec).find((c) => c.index === index);
	if (!item) return null;
	const reason = change.checked ? null : change.reason?.trim().replace(/\s+/g, " ") || null;
	const lines = spec.split("\n");
	lines[item.line] = lines[item.line]!.replace(/\[( |x|X)\]/, change.checked ? "[x]" : "[ ]");
	const [from, to] = bodyOf(lines, item);
	const body = lines.slice(from, to);
	const kept = body.filter((line) => !(OPEN_LINE.test(line) && (/^\s*/.exec(line)?.[0].length ?? 0) > item.indent));
	if (reason) kept.unshift(`${" ".repeat(item.indent + 2)}- Open: ${reason}`);
	lines.splice(from, to - from, ...kept);
	return { markdown: lines.join("\n"), item: { ...item, checked: change.checked, reason } };
}

/** Ticks the unticked items whose text is one of `texts`. Returns the new markdown and the texts it ticked. */
export function tickByText(spec: string, texts: Iterable<string>): { markdown: string; ticked: string[] } {
	const wanted = new Set(texts);
	let markdown = spec;
	const ticked: string[] = [];
	for (const item of criteriaLines(spec)) {
		if (item.checked || !wanted.has(item.text) || ticked.includes(item.text)) continue;
		// Ticking only changes lines at or under the item; the item numbers stay the same.
		const next = setCriterion(markdown, item.index, { checked: true });
		if (!next) continue;
		markdown = next.markdown;
		ticked.push(item.text);
	}
	return { markdown, ticked };
}
