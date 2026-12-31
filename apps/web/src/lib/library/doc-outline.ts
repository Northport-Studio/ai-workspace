/**
 * What the Docs app reads off a doc's document: its outline (the headings, for the sticky contents beside the text), how
 * long it is (words and reading time, in the meta line), and the templates an empty doc starts from. Pure, so tested.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import type { IconName } from "@yard/shared/ui";

export interface OutlineEntry {
	level: 1 | 2 | 3;
	text: string;
	/** Where the heading is in the document. */
	pos: number;
}

/** The headings of the document itself (not inside a list, a quote or a table), down to level 3. */
export function outlineOf(doc: PmNode): OutlineEntry[] {
	const out: OutlineEntry[] = [];
	doc.forEach((node, pos) => {
		if (node.type.name !== "heading") return;
		const text = node.textContent.trim();
		const level = Number(node.attrs.level) || 1;
		if (text && level <= 3) out.push({ level: level as 1 | 2 | 3, text, pos });
	});
	return out;
}

/** The heading the reader is at: the last one that starts at or above `pos`; the first when above them all. */
export function currentEntry(outline: readonly OutlineEntry[], pos: number): OutlineEntry | null {
	let found: OutlineEntry | null = outline[0] ?? null;
	for (const entry of outline) if (entry.pos <= pos) found = entry;
	return found;
}

export interface DocStats {
	words: number;
	/** At 230 words a minute, at least one minute once there is a word. */
	minutes: number;
}

const WORDS_PER_MINUTE = 230;

/** Words in text: runs of letters or digits (an apostrophe or hyphen inside a word keeps it one word). */
export function countWords(text: string): number {
	return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

export function docStats(doc: PmNode | string): DocStats {
	const text = typeof doc === "string" ? doc : doc.textBetween(0, doc.content.size, "\n", " ");
	const words = countWords(text);
	return { words, minutes: words ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0 };
}

/** The meta line's words: `1,204 words · 5 min read`. */
export function statsLabel(stats: DocStats): string {
	if (!stats.words) return "No words yet";
	return `${stats.words.toLocaleString("en-US")} ${stats.words === 1 ? "word" : "words"} · ${stats.minutes} min read`;
}

export interface DocTemplate {
	id: string;
	label: string;
	description: string;
	icon: IconName;
	/** What the doc starts with, as its markdown (the same text Raw shows). */
	markdown: string;
}

/** What an empty doc offers to start from. Each is plain markdown, so Raw reads and writes it as is. */
export const DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: "brief",
		label: "Brief",
		description: "Goal, context, acceptance criteria and open questions",
		icon: "file-text",
		markdown: "## Goal\n\nWhat this should change, in a sentence.\n\n## Context\n\nWhy now, and what we know.\n\n## Acceptance criteria\n\n- [ ] The first thing that must be true\n- [ ] The second\n\n## Open questions\n\n> [!NOTE]\n> Write what is not settled yet; comments can answer it.\n",
	},
	{
		id: "meeting",
		label: "Meeting notes",
		description: "Attendees, agenda, decisions and action items",
		icon: "users",
		markdown: "## Attendees\n\n- \n\n## Agenda\n\n1. \n\n## Decisions\n\n| Decision | Owner | Why |\n| --- | --- | --- |\n|  |  |  |\n\n## Action items\n\n- [ ] \n",
	},
	{
		id: "rfc",
		label: "Design proposal",
		description: "Problem, proposal, alternatives and rollout",
		icon: "layout-template",
		markdown: "## Problem\n\n\n## Proposal\n\n\n## Alternatives\n\n- \n\n## Rollout\n\n> [!WARNING]\n> What could go wrong, and how we would notice.\n\n## Open questions\n\n- \n",
	},
	{
		id: "runbook",
		label: "Runbook",
		description: "When to use it, the steps, and how to check",
		icon: "terminal",
		markdown: "## When to use this\n\n\n## Steps\n\n1. \n\n```sh\n# the command to run\n```\n\n## Check\n\n- [ ] It worked when…\n\n> [!CAUTION]\n> What not to do.\n",
	},
];
