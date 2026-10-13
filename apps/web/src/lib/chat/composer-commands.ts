import type { ComposerCommand } from "@yard/shared/ui";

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
	/** `/spec <what it should do>`. */
	spec?: () => void;
	/** `/new`: another chat. */
	newChat?: () => void;
	/** `/fork`: one's own chat from someone else's. */
	fork?: () => void;
	/** `/clear`: the conversation, when there is something to clear. */
	clear?: () => void;
	discard: () => void;
}

export function chatCommands(actions: ChatCommandActions): ComposerCommand[] {
	return [
		...(actions.running ? [{ name: "stop", summary: "Stop the agent's turn", run: actions.stop }] : []),
		{ name: "model", summary: "Choose the agent and model", run: actions.model },
		{ name: "attach", summary: "Attach files from this device", run: actions.attach },
		...(actions.spec ? [{ name: "spec", args: "<what it should do>", summary: "Start a project from this, with the selection as context", run: actions.spec }] : []),
		...(actions.newChat ? [{ name: "new", summary: "Start another chat in a new tab", run: actions.newChat }] : []),
		...(actions.fork ? [{ name: "fork", summary: "Start my own chat from this one, with this message", run: actions.fork }] : []),
		...(actions.clear ? [{ name: "clear", summary: "Clear this conversation: the agent starts fresh", run: actions.clear }] : []),
		{ name: "discard", summary: "Empty the message, its attachments and context", run: actions.discard },
	];
}
