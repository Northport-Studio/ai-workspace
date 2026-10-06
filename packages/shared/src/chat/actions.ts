import { ChatAction } from "../contract/agent.ts";

/**
 * Offers an agent makes instead of doing something: send a request to the
 * Yard team, connect what is missing, or change a workspace setting. The
 * agent ends its reply with a fenced block the chat renders as cards:
 *
 *   ```json chat-actions
 *   [{ "kind": "feedback", "title": "Generate videos with Luma", "summary": "…" },
 *    { "kind": "connect", "target": "integration", "integration": "luma", "label": "Connect Luma" }]
 *   ```
 *
 * When the box itself falls short, the agent points to a setting, or
 * suggests the missing piece as an environment gap:
 *
 *   ```json chat-actions
 *   [{ "kind": "configure", "target": "workspace-runner", "label": "Turn on the GPU", "text": "…" },
 *    { "kind": "feedback", "area": "environment", "title": "ffmpeg is missing", "summary": "…" }]
 *   ```
 */
const FENCE_RE = /```json\s+chat-actions\s*\n([\s\S]*?)\n```/i;

/** The actions in a reply, or an empty list. Anything that does not fit the schema is dropped, never thrown on. */
export function parseChatActions(text: string): ChatAction[] {
	if (!text.includes("chat-actions")) return [];
	const match = text.match(FENCE_RE);
	if (!match) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(match[1]!);
	} catch {
		return [];
	}
	const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { actions?: unknown })?.actions) ? (parsed as { actions: unknown[] }).actions : [];
	const out: ChatAction[] = [];
	for (const raw of list) {
		const action = ChatAction.safeParse(raw);
		if (action.success) out.push(action.data);
		if (out.length === 4) break;
	}
	return out;
}

/** The reply without its action fence. */
export const stripChatActions = (text: string): string => text.replace(FENCE_RE, "").trim();
