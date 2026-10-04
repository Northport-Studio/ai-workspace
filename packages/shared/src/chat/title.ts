/** Characters of its first message a chat is called by. */
const TITLE_CHARS = 60;

/** What a chat is called in its tab: the first line of its first message, cut short. Null when that says nothing. */
export function chatTitle(text: string): string | null {
	const line = text.trim().split("\n")[0]?.replace(/\s+/g, " ").trim() ?? "";
	if (!line) return null;
	return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1).trimEnd()}…` : line;
}
