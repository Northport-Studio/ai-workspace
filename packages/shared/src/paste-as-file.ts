/**
 * Long pasted text goes into a message as a text file rather than as text: a composer that can attach files asks
 * `pasteAsFile` on every paste of plain text. The threshold is the person's (`Preferences.composer.pasteAsFileAt`);
 * the limit is what the field may send, and a paste that would pass it always becomes a file.
 */

/** What a composer converts from when the person has not chosen: pasted text this long or longer. */
export const PASTE_AS_FILE_DEFAULT = 10_000;
/** The range the setting accepts. */
export const PASTE_AS_FILE_MIN = 1_000;
export const PASTE_AS_FILE_MAX = 100_000;

/** How a composer treats pasted text: `threshold` null is "never by length"; `limit` null is "no limit known". */
export interface PasteTextRule {
	threshold: number | null;
	limit: number | null;
}

export interface PasteInput extends PasteTextRule {
	/** The text on the clipboard. */
	pasted: string;
	/** What the field holds now. */
	value: string;
	/** The selection the paste replaces (both the caret when nothing is selected). */
	selection: { start: number; end: number };
}

/** The length of the field once `pasted` replaces the selection. */
export function lengthAfterPaste(input: Pick<PasteInput, "pasted" | "value" | "selection">): number {
	const start = Math.max(0, Math.min(input.selection.start, input.value.length));
	const end = Math.max(start, Math.min(input.selection.end, input.value.length));
	return input.value.length - (end - start) + input.pasted.length;
}

/** "file" when the paste is at least the threshold, or would put the field over its limit; "text" otherwise. */
export function pasteAsFile(input: PasteInput): "file" | "text" {
	if (input.pasted.length === 0) return "text";
	if (input.threshold !== null && input.pasted.length >= input.threshold) return "file";
	if (input.limit !== null && lengthAfterPaste(input) > input.limit) return "file";
	return "text";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The name of a converted paste, in local time: `pasted-text-2026-11-13-1432.txt`. */
export function pastedTextName(now: Date): string {
	return `pasted-text-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.txt`;
}

/** The person's threshold from their preferences: the default when not set, null when turned off. */
export function pasteThreshold(preferences: { composer?: { pasteAsFileAt?: number | null } } | null | undefined): number | null {
	const at = preferences?.composer?.pasteAsFileAt;
	return at === undefined ? PASTE_AS_FILE_DEFAULT : at;
}
