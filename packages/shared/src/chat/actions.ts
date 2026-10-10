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
 *
 * Setting up apps, the agent proposes each app as an editable card the person
 * confirms (`{ "kind": "app", "repo": "web", "name": "web", "spec": {…} }`), and
 * a monitor the same way (`{ "kind": "monitor", "monitor": "flow", "name": …, "steps": […] }`).
 */
const MAX_OTHER_ACTIONS = 4;
const MAX_APP_ACTIONS = 12;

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
	// App proposals come one per app, so they have a cap of their own beside the other offers.
	const out: ChatAction[] = [];
	let apps = 0;
	let others = 0;
	for (const raw of list) {
		const action = ChatAction.safeParse(raw);
		if (!action.success) continue;
		// Monitor proposals come one per monitor too, and share the apps' cap.
		if (action.data.kind === "app" || action.data.kind === "monitor" ? apps++ >= MAX_APP_ACTIONS : others++ >= MAX_OTHER_ACTIONS) continue;
		out.push(action.data);
	}
	return out;
}

/** The reply without its action fence. */
export const stripChatActions = (text: string): string => text.replace(FENCE_RE, "").trim();
