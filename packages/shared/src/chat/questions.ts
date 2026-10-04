/**
 * Questions an agent asks mid-task. The agent ends its reply with a fenced
 * block the chat renders as a form:
 *
 *   ```json chat-questions
 *   [{ "id": "q1", "question": "Which table?", "type": "choice", "options": ["users", "accounts"] }]
 *   ```
 */
export interface ChatQuestion {
	id: string;
	question: string;
	type: "choice" | "multi" | "text";
	options?: string[];
}

const FENCE_RE = /```json\s+chat-questions\s*\n([\s\S]*?)\n```/i;

/** The questions in a reply, or an empty list. Malformed entries are dropped, never thrown on. */
export function parseChatQuestions(text: string): ChatQuestion[] {
	if (!text.includes("chat-questions")) return [];
	const match = text.match(FENCE_RE);
	if (!match) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(match[1]!);
	} catch {
		return [];
	}
	// Both a bare array and `{ "questions": [...] }` are accepted; models produce either.
	const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { questions?: unknown })?.questions) ? (parsed as { questions: unknown[] }).questions : [];
	const out: ChatQuestion[] = [];
	for (const raw of list) {
		if (!raw || typeof raw !== "object") continue;
		const r = raw as Record<string, unknown>;
		const id = typeof r.id === "string" ? r.id.trim() : "";
		const question = typeof r.question === "string" ? r.question.trim() : "";
		const type = r.type === "choice" || r.type === "multi" || r.type === "text" ? r.type : null;
		if (!id || !question || !type) continue;
		const options = (Array.isArray(r.options) ? r.options : [])
			.map((o) => (typeof o === "string" ? o : o && typeof o === "object" && typeof (o as { value?: unknown }).value === "string" ? (o as { value: string }).value : ""))
			.map((o) => o.trim())
			.filter(Boolean)
			.slice(0, 12);
		if (type !== "text" && options.length === 0) continue;
		out.push(type === "text" ? { id, question, type } : { id, question, type, options });
		if (out.length === 8) break;
	}
	return out;
}

/** The reply without its question fence, for display next to the form. */
export const stripChatQuestions = (text: string): string => text.replace(FENCE_RE, "").trim();

/** Turns a filled-in form into the message sent back to the agent. A note, when given, follows the answers as one more block. */
export function formatAnswers(questions: ChatQuestion[], answers: Record<string, string | string[]>, note?: string): string {
	const blocks = questions.map((q) => {
		const a = answers[q.id];
		const value = Array.isArray(a) ? a.join(", ") : (a ?? "");
		return `**${q.question}**\n${value.trim() || "(no answer)"}`;
	});
	if (note?.trim()) blocks.push(`**Anything else**\n${note.trim()}`);
	return blocks.join("\n\n");
}
