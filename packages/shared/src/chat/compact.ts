/**
 * Summarizing a chat to carry it on in a new one: `/compact` sends this to the owner's own chat, and "Summarize and
 * continue" asks it once (no tools) over someone else's chat, on the caller's own account. One text for both.
 */
export const COMPACT_PROMPT =
	"Summarize this conversation so a fresh chat can continue it with no other context. Cover the goal, what was decided and why, what is done (files and changes), what is still open or next, and any constraints or preferences I gave. Be complete but concise, in plain Markdown. Do not make changes or run tools: reply with the summary only.";

/** The first message of the chat a summary starts (`/compact`, "Summarize and continue"). */
export function compactedStart(summary: string): string {
	return `This chat continues an earlier conversation that was compacted. Summary of it:\n\n${summary.trim()}\n\nReply with one short line that you have the context and are ready to continue.`;
}
