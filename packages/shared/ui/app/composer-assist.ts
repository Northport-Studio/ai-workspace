/**
 * What a composer offers while someone types: `/commands` at the start of the
 * text, and `@` anywhere after a space: things to add as context (docs, blocks,
 * repositories) and workspace files. Plain functions; the composers
 * keep which entry is highlighted. Ported from Eye of Horus's `mentions.ts`.
 */
import type { IconName } from "../icons.ts";
import type { Reference } from "../../src/doc/schema.ts";

export interface ComposerCommand {
	/** Typed after the `/`, e.g. `stop`. */
	name: string;
	/** Argument hint shown after the name, e.g. `<topic>`. */
	args?: string;
	summary?: string;
	/** Runs at once; the text is cleared. */
	run?: () => void;
	/** Put in place of the typed command instead, e.g. `/investigate `, with the caret after it. */
	insert?: string;
}

/** Something `@` adds to the context as a chip, rather than as text: a doc, a block, a repository. */
export interface ComposerRef {
	id: string;
	label: string;
	/** Said at the right of its row: "Docs", "Uploads", "Repository". */
	group?: string;
	/** Drawn before the label: the kind's icon. */
	icon?: IconName;
	/** Written into the text where `@` was typed, shown there as a chip (`[[doc:…]](Label)`), so the message says what it means. */
	reference?: Reference;
}

export type ComposerSuggestion = { kind: "command"; command: ComposerCommand } | { kind: "ref"; ref: ComposerRef } | { kind: "file"; path: string };

/** The `@token` right before the caret (after the start or whitespace); `start` is the index of the `@`. */
export function currentMention(value: string, caret: number): { start: number; query: string } | null {
	const match = value.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
	if (!match) return null;
	const query = match[1] ?? "";
	return { start: caret - query.length - 1, query };
}

/** The `/command` being typed: the text starts with `/` and the caret is still in its first word. */
export function currentCommand(value: string, caret: number): { query: string } | null {
	if (!value.startsWith("/")) return null;
	const space = value.search(/\s/);
	if (space >= 0 && caret > space) return null;
	return { query: value.slice(1, space >= 0 ? space : value.length) };
}

/** Files whose path contains `query`: names that start with it first, then shorter paths. */
export function filterFiles(files: readonly string[], query: string, limit = 8): string[] {
	const q = query.toLowerCase();
	if (!q) return files.slice(0, limit);
	const starts = (path: string) => (path.split("/").pop()!.toLowerCase().startsWith(q) ? 0 : 1);
	return files
		.filter((path) => path.toLowerCase().includes(q))
		.sort((a, b) => starts(a) - starts(b) || a.length - b.length)
		.slice(0, limit);
}

/** How well a label matches: 0 it starts with the query, 1 a word of it does (`road` in "Product roadmap"), 2 it holds it, else -1. */
function refRank(label: string, q: string): number {
	const text = label.toLowerCase();
	if (text.startsWith(q)) return 0;
	if (text.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(q))) return 1;
	return text.includes(q) ? 2 : -1;
}

/** Refs whose label holds `query`: labels that start with it first, then those with a word that does, then the rest. */
export function filterRefs(refs: readonly ComposerRef[], query: string, limit = 8): ComposerRef[] {
	const q = query.toLowerCase();
	if (!q) return refs.slice(0, limit);
	return refs
		.map((ref) => ({ ref, rank: refRank(ref.label, q) }))
		.filter((entry) => entry.rank >= 0)
		.sort((a, b) => a.rank - b.rank)
		.slice(0, limit)
		.map((entry) => entry.ref);
}

/** What to offer for the text and caret, or nothing. After `@`: the refs first, then the files. */
export function suggestionsFor(value: string, caret: number, commands: readonly ComposerCommand[], files: readonly string[], refs: readonly ComposerRef[] = []): ComposerSuggestion[] {
	const command = commands.length ? currentCommand(value, caret) : null;
	if (command) {
		const q = command.query.toLowerCase();
		return commands.filter((c) => c.name.toLowerCase().startsWith(q)).map((c) => ({ kind: "command", command: c }));
	}
	const mention = files.length || refs.length ? currentMention(value, caret) : null;
	if (mention) {
		const found = filterRefs(refs, mention.query).map((ref): ComposerSuggestion => ({ kind: "ref", ref }));
		return [...found, ...filterFiles(files, mention.query, Math.max(0, 8 - found.length)).map((path): ComposerSuggestion => ({ kind: "file", path }))];
	}
	return [];
}

/** The text and caret after picking `item`; `run` is to be called once the text is in. */
export function applySuggestion(value: string, caret: number, item: ComposerSuggestion): { value: string; caret: number; run?: () => void } {
	if (item.kind === "command") {
		const space = value.search(/\s/);
		const rest = space >= 0 ? value.slice(space).trimStart() : "";
		if (item.command.run) return { value: rest, caret: 0, run: item.command.run };
		const insert = item.command.insert ?? `/${item.command.name} `;
		return { value: insert + rest, caret: insert.length };
	}
	const mention = currentMention(value, caret);
	if (!mention) return { value, caret };
	const before = value.slice(0, mention.start);
	const after = value.slice(caret);
	// A ref becomes a chip: the typed `@query` goes.
	if (item.kind === "ref") return { value: before + after.replace(/^\s+/, ""), caret: before.length };
	const token = `@${item.path} `;
	return { value: before + token + after.replace(/^\s+/, ""), caret: before.length + token.length };
}
