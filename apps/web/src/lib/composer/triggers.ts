/**
 * The composer's typed triggers (step F51): `@` mentions a person or an agent, `#` links an object, `/` runs a command
 * (only as the message's first word). Pure: what is being typed at the caret, and the text after a suggestion is picked.
 */

export type TriggerChar = "@" | "#" | "/";

export interface Trigger {
	char: TriggerChar;
	/** What follows the trigger up to the caret. */
	query: string;
	/** Where the trigger character is. */
	start: number;
}

const CHARS: TriggerChar[] = ["@", "#", "/"];

/** The trigger being typed at `caret`, or null: it starts a word, and the word has no space yet. */
export function triggerAt(value: string, caret: number): Trigger | null {
	const before = value.slice(0, Math.max(0, Math.min(caret, value.length)));
	const m = /(^|\s)([@#/])([^\s@#/]{0,40})$/.exec(before);
	if (!m) return null;
	const char = m[2] as TriggerChar;
	if (!CHARS.includes(char)) return null;
	const start = before.length - m[3]!.length - 1;
	// A command is only the message's first word.
	if (char === "/" && before.slice(0, start).trim() !== "") return null;
	return { char, query: m[3]!, start };
}

/** The text with the trigger and its query replaced by `token` and a space; the caret goes after it. */
export function complete(value: string, trigger: Trigger, token: string): { value: string; caret: number } {
	const end = trigger.start + 1 + trigger.query.length;
	const rest = value.slice(end).replace(/^\s/, "");
	const head = `${value.slice(0, trigger.start)}${token} `;
	return { value: head + rest, caret: head.length };
}
