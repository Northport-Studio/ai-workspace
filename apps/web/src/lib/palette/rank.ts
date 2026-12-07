/**
 * The command palette's search: which commands a query finds, best first, gathered into their sections. Pure, so it
 * is unit-tested on its own; `palette.svelte.ts` builds the commands.
 */
import type { IconName, WorkRef } from "@yard/shared/ui";

export interface PaletteCommand {
	id: string;
	/** The heading it is listed under: Projects, Blocks, Settings, Actions. */
	section: string;
	title: string;
	/** A few quiet words after the title: "closed", "note", "/account". */
	hint?: string;
	/** Its shortcut as `KEYS` writes it (`Mod+K`). */
	keys?: string;
	/** Its shortcut as this machine writes it (`⌘↵`), shown at the right of its row. */
	shortcut?: string;
	/** What it is, before its title: `layers` for a project. */
	icon?: IconName;
	/** More words it is found by, after the title. */
	keywords?: string;
	/** Listed when nothing is typed. */
	suggested?: boolean;
	/** Which chip it is under (plan 7); its section's when absent (`kindOfSection`). */
	kind?: PaletteKind;
	/** When it last changed (ISO): of two equal matches the recent one goes first. */
	at?: string;
	/** The project it belongs to: what is in the open project goes first. */
	project?: string;
	/** Its address, for ⌘↵ (open in a new pane) and Copy link. */
	href?: string;
	/** What a chat takes of it, for ⇥ (add to the chat) and the tray. */
	ref?: WorkRef;
	run: () => void;
}

/** The palette's chips (plan 7): what each row is. */
export type PaletteKind = "project" | "file" | "doc" | "chat" | "person" | "action" | "mod";
export type PaletteScope = "all" | PaletteKind;

export const PALETTE_CHIPS: { id: PaletteScope; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "project", label: "Projects" },
	{ id: "file", label: "Files" },
	{ id: "doc", label: "Docs" },
	{ id: "chat", label: "Chats" },
	{ id: "person", label: "People" },
	{ id: "action", label: "Actions" },
	{ id: "mod", label: "Mods" },
];

const SECTION_KIND: Record<string, PaletteKind> = { Projects: "project", Files: "file", Docs: "doc", Prototypes: "doc", Sheets: "doc", Blocks: "doc", Chats: "chat", People: "person", Actions: "action", Settings: "action", Mods: "mod", Workspaces: "project" };

/** What a row is: its own kind, else its section's; the server's rows (Everywhere) count as docs. */
export const kindOf = (command: PaletteCommand): PaletteKind => command.kind ?? SECTION_KIND[command.section] ?? "doc";

/**
 * A `/` prefix narrows to one chip: `/f hero`, `/files hero`, `/people sam`. The word may be any start of the
 * chip's name; `/` alone, or a word no chip starts with, is searched as typed.
 */
export function parseScope(query: string): { scope: PaletteScope | null; rest: string } {
	const match = /^\/(\w+)(?:\s+|$)/.exec(query);
	if (!match) return { scope: null, rest: query };
	const word = match[1]!.toLowerCase();
	const chip = PALETTE_CHIPS.find((c) => c.id !== "all" && c.label.toLowerCase().startsWith(word));
	return chip ? { scope: chip.id, rest: query.slice(match[0].length) } : { scope: null, rest: query };
}

/** What lifts a match (plan 7): the recent and what is in the open project. */
export interface RankBoost {
	now?: number;
	openProject?: string | null;
}

const DAY = 86_400_000;
/** At most this many points for being changed just now, halving about every five days. */
const RECENT_POINTS = 4;
const OPEN_PROJECT_POINTS = 3;

/** The points a row gets beyond its match. */
export function boostOf(command: PaletteCommand, boost: RankBoost): number {
	let points = 0;
	const at = command.at ? Date.parse(command.at) : NaN;
	if (!Number.isNaN(at)) {
		const age = Math.max(0, (boost.now ?? Date.now()) - at) / DAY;
		points += RECENT_POINTS * Math.exp(-age / 7);
	}
	if (boost.openProject && command.project === boost.openProject) points += OPEN_PROJECT_POINTS;
	return points;
}

/** How many rows of each chip match `query` (the chips' counts). */
export function countKinds(commands: PaletteCommand[], query: string): Record<PaletteScope, number> {
	const counts = Object.fromEntries(PALETTE_CHIPS.map((chip) => [chip.id, 0])) as Record<PaletteScope, number>;
	const q = query.trim();
	for (const command of commands) {
		if (q ? commandScore(command, q) === null : !command.suggested) continue;
		counts[kindOf(command)]++;
		counts.all++;
	}
	return counts;
}

export interface PaletteSection {
	section: string;
	items: PaletteCommand[];
}

/** At most this many rows per section while searching. */
export const SECTION_LIMIT = 8;
/** Below any match in the title: one only in the section or keywords. */
const ELSEWHERE = -1000;
const WORD_START = /[\s\-_/.·:]/;

/**
 * How well `query` matches `text` as scattered letters: each letter of the query, in order, somewhere in the text.
 * Runs of letters in a row and letters at the start of a word score higher. Null when it does not match.
 */
export function fuzzyScore(text: string, query: string): number | null {
	const hay = text.toLowerCase();
	const needle = query.toLowerCase().replace(/\s+/g, "");
	if (!needle) return 0;
	// Tried from each place the first letter is, so "note" finds the word in "New note" and not its first n.
	let best: number | null = null;
	for (let start = hay.indexOf(needle[0]!); start >= 0; start = hay.indexOf(needle[0]!, start + 1)) {
		const score = scoreFrom(hay, needle, start);
		if (score !== null && (best === null || score > best)) best = score;
	}
	if (best === null) return null;
	// A query found as it was typed beats the same letters apart; of two equal matches the shorter text wins.
	if (hay.includes(query.toLowerCase().trim())) best += 5;
	return best - hay.length * 0.01;
}

/** The letters of `needle` matched in order from `start`, each at its next occurrence. */
function scoreFrom(hay: string, needle: string, start: number): number | null {
	let previous = start - 2;
	let run = 0;
	let score = 0;
	let at = start;
	for (let i = 0; i < needle.length; i++) {
		if (i > 0) at = hay.indexOf(needle[i]!, previous + 1);
		if (at < 0) return null;
		let points = 1;
		if (at === previous + 1) {
			run++;
			points += 2 * run;
		} else run = 0;
		if (at === 0 || WORD_START.test(hay[at - 1]!)) points += 4;
		score += points;
		previous = at;
	}
	return score;
}

/** How well a command matches: its title first, then (well below any title match) its section and keywords. */
export function commandScore(command: PaletteCommand, query: string): number | null {
	const title = fuzzyScore(command.title, query);
	if (title !== null) return title;
	const elsewhere = fuzzyScore(`${command.section} ${command.keywords ?? ""}`, query);
	return elsewhere === null ? null : ELSEWHERE + elsewhere;
}

/**
 * What the palette lists for `query`. Nothing typed: the suggested commands (recent projects, then the quick
 * actions), in the order given. Otherwise the matches, each section's best first, the sections ordered by their best.
 */
export function rank(commands: PaletteCommand[], query: string, boost: RankBoost = {}): PaletteSection[] {
	const q = query.trim();
	if (!q) return group(commands.filter((command) => command.suggested));
	const scored = commands
		.map((command, index) => {
			const score = commandScore(command, q);
			return { command, index, score: score === null ? null : score + boostOf(command, boost) };
		})
		.filter((entry): entry is { command: PaletteCommand; index: number; score: number } => entry.score !== null)
		.sort((a, b) => b.score - a.score || a.index - b.index);
	return group(scored.map((entry) => entry.command), SECTION_LIMIT);
}

/** Gathers commands into sections, in the order each section first appears. */
function group(commands: PaletteCommand[], limit = Infinity): PaletteSection[] {
	const sections = new Map<string, PaletteCommand[]>();
	for (const command of commands) {
		const list = sections.get(command.section) ?? [];
		if (list.length < limit) list.push(command);
		sections.set(command.section, list);
	}
	return [...sections].map(([section, items]) => ({ section, items }));
}

/** The rows in the order the palette shows them, for moving the selection. */
export const flatten = (sections: PaletteSection[]): PaletteCommand[] => sections.flatMap((section) => section.items);
