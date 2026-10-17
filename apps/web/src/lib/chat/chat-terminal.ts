import type { ChatController } from "./chat.svelte.ts";

/** Agents whose CLI runs in a terminal: Claude Code and Codex (and the scripted agent the tests use). */
const TERMINAL_AGENTS: ReadonlySet<string> = new Set(["claude", "codex", "fake"]);

/**
 * "Open in terminal" is offered on this chat: the person's own (not a block's or an investigation's, which are
 * everyone's), on an agent that has a terminal, or one whose agent already runs in its terminal session.
 */
export function offersTerminal(chat: ChatController | null | undefined, provider: string | null | undefined): boolean {
	if (!chat?.id || !chat.loaded || !chat.mine) return false;
	if (chat.inTerminal) return true;
	return chat.scope !== "prototype" && chat.scope !== "investigation" && TERMINAL_AGENTS.has(provider ?? "");
}

/**
 * Shows the chat's terminal session in the bottom panel: the live one (a turn of the chat runs in it), or one opened
 * now. `stopFirst` stops a headless turn first ("Stop and open"). False when it did not open.
 */
export async function showChatTerminal(
	session: { showAgentTerminal(terminalId: string, chatId: string, container: string | null): void },
	chat: ChatController,
	choice: { provider?: string; model?: string; effort?: string },
	container: string | null,
	stopFirst = false,
): Promise<boolean> {
	const chatId = chat.id;
	if (!chatId) return false;
	const terminalId = stopFirst ? await chat.stopAndOpenTerminal() : await chat.openTerminal(choice as Parameters<ChatController["openTerminal"]>[0]);
	if (!terminalId) return false;
	session.showAgentTerminal(terminalId, chatId, container);
	return true;
}
