import { WORK_MODES, type ComposerCommand, type WorkMode } from "@yard/shared/ui";

/**
 * What a chat composer can be asked for with a `/` command: the main chat panel's and a board's doc chat offer the
 * same list, each with the actions it has. A command whose action is left out is not offered.
 */
export interface ChatCommandActions {
	/** The agent's turn runs: `/stop`. */
	running: boolean;
	stop: () => void;
	model: () => void;
	attach: () => void;
	/** `/screenshot`: where the browser can capture a screen. */
	screenshot?: () => void;
	/** `/spec <what it should do>`. */
	spec?: () => void;
	/** `/new`: another chat. */
	newChat?: () => void;
	/** What `/new` says it does: "Start another chat on Pain points". */
	newChatSummary?: string;
	/** `/fork`: one's own chat from someone else's. */
	fork?: () => void;
	/** `/clear`: the conversation, when there is something to clear. */
	clear?: () => void;
	/** `/compact`: summarize this conversation and continue in a new chat that starts from the summary. */
	compact?: () => void;
	discard: () => void;
}

export const COMPACT_PROMPT =
	"Summarize this conversation so a fresh chat can continue it with no other context. Cover the goal, what was decided and why, what is done (files and changes), what is still open or next, and any constraints or preferences I gave. Be complete but concise, in plain Markdown. Do not make changes or run tools: reply with the summary only.";

/** The first message of the chat `/compact` starts. */
export function compactedStart(summary: string): string {
	return `This chat continues an earlier conversation that was compacted. Summary of it:\n\n${summary.trim()}\n\nReply with one short line that you have the context and are ready to continue.`;
}

export function chatCommands(actions: ChatCommandActions): ComposerCommand[] {
	return [
		...(actions.running ? [{ name: "stop", summary: "Stop the agent's turn", run: actions.stop }] : []),
		{ name: "model", summary: "Choose the agent and model", run: actions.model },
		{ name: "attach", summary: "Attach files from this device", run: actions.attach },
		...(actions.screenshot ? [{ name: "screenshot", summary: "Attach a screenshot of a screen, window or tab", run: actions.screenshot }] : []),
		...(actions.spec ? [{ name: "spec", args: "<what it should do>", summary: "Start a project from this, with the selection as context", run: actions.spec }] : []),
		...(actions.newChat ? [{ name: "new", summary: actions.newChatSummary ?? "Start another chat in a new tab", run: actions.newChat }] : []),
		...(actions.fork ? [{ name: "fork", summary: "Start my own chat from this one, with this message", run: actions.fork }] : []),
		...(actions.clear ? [{ name: "clear", summary: "Clear this conversation: the agent starts fresh", run: actions.clear }] : []),
		...(actions.compact ? [{ name: "compact", summary: "Summarize this conversation and continue in a new chat", run: actions.compact }] : []),
		{ name: "discard", summary: "Empty the message, its attachments and context", run: actions.discard },
	];
}

/** What the work composer offers with `/`: the modes, the spec-first switch, the model, Attach and Discard. */
export interface WorkCommandActions {
	modes: WorkMode[];
	mode: (mode: WorkMode) => void;
	/** `/spec`: Work, with a spec first. */
	spec: () => void;
	model: () => void;
	attach: () => void;
	discard: () => void;
}

export function workCommands(actions: WorkCommandActions): ComposerCommand[] {
	return [
		...WORK_MODES.filter((item) => actions.modes.includes(item.value)).map((item) => ({ name: item.value, summary: `Switch to ${item.label}`, run: () => actions.mode(item.value) })),
		{ name: "spec", summary: "Work, with a spec written first", run: actions.spec },
		{ name: "model", summary: "Choose the agent and model", run: actions.model },
		{ name: "attach", summary: "Attach files from this device", run: actions.attach },
		{ name: "discard", summary: "Empty the message, its attachments and context", run: actions.discard },
	];
}
