/**
 * Voices: pure `(text) => text` transforms for the assistant's prose in the chat (see `ThemeDef.voice`).
 * They run on the reply's markdown before it is rendered, and leave everything that is not prose alone:
 * fenced and inline code, links, paths, commit hashes and lines that look like tool output.
 */

const FENCE = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?(\n\2[^\n]*(?=\n|$)|$)/g;
const PROTECT = /`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+|<[^>\n]+>|(?:[\w.-]+\/)+[\w.-]+|\b[0-9a-f]{7,40}\b/g;

/** Runs `fn` over the prose of a markdown text only: code, links, paths and hashes are put back untouched. */
export function onProse(text: string, fn: (prose: string) => string): string {
	const kept: string[] = [];
	const hold = (chunk: string) => `\u0000${kept.push(chunk) - 1}\u0000`;
	const masked = text.replace(FENCE, (m) => hold(m)).replace(PROTECT, (m) => hold(m));
	return fn(masked).replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)] ?? "");
}

const OPENERS: [RegExp, string][] = [
	[/^(Done|All done)\b[.!]?/m, "$1! ✨🎉"],
	[/\bI(?:'ve| have) (?:made|added|written|created)\b/g, "I've 🚀 gone ahead and delved into making"],
	[/\bHere(?:'s| is)\b/g, "Here's ✨"],
];

/** AI Slop: a little too excited, with a "Let's delve" and emojis after sentences. Prose only. */
export function aiSlopVoice(text: string): string {
	return onProse(text, (prose) => {
		let out = prose;
		for (const [pattern, replacement] of OPENERS) out = out.replace(pattern, replacement);
		out = out.replace(/\b(?:Let me|I will|I'll) (?:look|check|read|start)\b/g, "Let's delve into it 🔍 and look");
		// An emoji after every other sentence.
		let sentences = 0;
		out = out.replace(/([a-z)])\.(\s|$)/g, (m, c: string, space: string) => (sentences++ % 2 === 0 ? `${c}. 🚀${space}` : m));
		return out;
	});
}
