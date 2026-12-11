/**
 * References in a message box, drawn the way Discord draws a mention: the text a message is sent with keeps each
 * reference as markdown (`[[doc:doc_k2m9xq]](Design 2)`, what agents and the feed read), while the box shows it as
 * `@Design 2`, one chip that is added or taken away whole. These map the sent text (the "markup") to what the box
 * shows and back, so a plain `<textarea>` can stay the field: every edit in it is turned into an edit of the markup.
 */
import { readReference, writeReference } from "../../../src/doc/markdown.ts";
import type { Reference } from "../../../src/doc/schema.ts";

/** One reference as the box shows it: where it is in the markup (`from`–`to`) and in the box (`at`–`end`). */
export interface ShownToken {
	from: number;
	to: number;
	at: number;
	end: number;
	ref: Reference;
	/** What the box shows for it: `@` and its label. */
	text: string;
}

export interface ShownText {
	/** The text in the box. */
	shown: string;
	tokens: ShownToken[];
	/** The box's text with every chip masked, for what reads the words being typed (`@` and `/` lists). */
	masked: string;
}

/** Stands for a chip's characters in `masked`: neither a space nor an `@`, so no list opens on a chip. */
const MASK = "⁣";

/** The `@label` a reference shows as: its title, else what it points at. */
export const tokenText = (ref: Reference): string => `@${ref.title || ref.target}`;

/** The references in `markup` and what the box shows for it. Text that only looks like a reference stays text. */
export function showText(markup: string): ShownText {
	const tokens: ShownToken[] = [];
	let shown = "";
	let masked = "";
	let plainFrom = 0;
	let at = markup.indexOf("[[");
	while (at >= 0) {
		const found = readReference(markup.slice(at));
		if (!found) {
			at = markup.indexOf("[[", at + 1);
			continue;
		}
		const plain = markup.slice(plainFrom, at);
		shown += plain;
		masked += plain;
		const text = tokenText(found.ref);
		tokens.push({ from: at, to: at + found.length, at: shown.length, end: shown.length + text.length, ref: found.ref, text });
		shown += text;
		masked += MASK.repeat(text.length);
		plainFrom = at + found.length;
		at = markup.indexOf("[[", plainFrom);
	}
	const rest = markup.slice(plainFrom);
	return { shown: shown + rest, masked: masked + rest, tokens };
}

/** A place in the box as a place in the markup; inside a chip it is the chip's start, or its end with `after`. */
export function toMarkup(text: ShownText, pos: number, after = false): number {
	let offset = 0;
	for (const token of text.tokens) {
		if (pos <= token.at) break;
		if (pos < token.end) return after ? token.to : token.from;
		offset = token.to - token.end;
	}
	return pos + offset;
}

/** A place in the markup as a place in the box; inside a reference it is the chip's end. */
export function toShown(text: ShownText, pos: number): number {
	let offset = 0;
	for (const token of text.tokens) {
		if (pos <= token.from) break;
		if (pos < token.to) return token.end;
		offset = token.to - token.end;
	}
	return pos - offset;
}

/** The chip that holds `pos` (between its first and last character), if any. */
export const tokenAt = (text: ShownText, pos: number): ShownToken | null => text.tokens.find((token) => pos > token.at && pos < token.end) ?? null;

/**
 * The chip the caret is in or right next to, for its card while typing: none while text is selected. Between two
 * chips that touch, the one the caret just passed (it ends there) wins.
 */
export function tokenNear(text: ShownText, start: number, end = start): ShownToken | null {
	if (start !== end) return null;
	return text.tokens.find((token) => token.end === start) ?? text.tokens.find((token) => start >= token.at && start <= token.end) ?? null;
}

/**
 * The box's text changed to `next`, the caret now at `caret`: the markup that edit makes. A chip the edit touches
 * goes whole (Backspace at its end takes the chip, not its last letter); what was typed stays. Returns the markup
 * and the caret in the box's text of it.
 */
export function editShown(markup: string, next: string, caret: number, selected?: { start: number; end: number }): { markup: string; caret: number } {
	const text = showText(markup);
	const old = text.shown;
	if (old === next) return { markup, caret };
	let start: number;
	let end: number;
	let typed: string;
	const kept = selected ? next.length - (old.length - (selected.end - selected.start)) : -1;
	if (selected && selected.end > selected.start && kept >= 0 && next.startsWith(old.slice(0, selected.start)) && next.endsWith(old.slice(selected.end))) {
		// What was selected was replaced (typed over, cut, the whole text set at once): that is the change, exactly.
		start = selected.start;
		end = selected.end;
		typed = next.slice(start, start + kept);
	} else {
		// The changed part: the longest common start and end, with the caret at or after where the change ends.
		let suffix = 0;
		const maxSuffix = Math.min(old.length, next.length, next.length - caret);
		while (suffix < maxSuffix && old[old.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
		let prefix = 0;
		const maxPrefix = Math.min(old.length - suffix, next.length - suffix, caret);
		while (prefix < maxPrefix && old[prefix] === next[prefix]) prefix++;
		start = prefix;
		end = old.length - suffix;
		typed = next.slice(prefix, next.length - suffix);
	}
	// A chip the change reaches into goes whole.
	for (const token of text.tokens) {
		const reached = end > start ? token.at < end && token.end > start : token.at < start && token.end > start;
		if (!reached) continue;
		start = Math.min(start, token.at);
		end = Math.max(end, token.end);
	}
	const from = toMarkup(text, start);
	const to = toMarkup(text, end, true);
	const result = markup.slice(0, from) + typed + markup.slice(to);
	return { markup: result, caret: toShown(showText(result), from + typed.length) };
}

/**
 * The markup with the `@query` typed between `start` and `caret` (places in the box) replaced by a reference to
 * `ref`, and a space after it. Null when the reference cannot be written (a kind the markdown has no form for).
 */
export function insertToken(markup: string, start: number, caret: number, ref: Reference): { markup: string; caret: number } | null {
	const written = writeReference(ref);
	if (!written) return null;
	const text = showText(markup);
	const from = toMarkup(text, start);
	const to = toMarkup(text, caret, true);
	const after = markup.slice(to).replace(/^[^\S\n]+/, "");
	const result = `${markup.slice(0, from)}${written} ${after}`;
	return { markup: result, caret: toShown(showText(result), from + written.length + 1) };
}
