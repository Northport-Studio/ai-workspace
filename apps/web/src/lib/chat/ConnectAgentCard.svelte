<script lang="ts">
	/*
	 * A message was refused because this person has no agent account for it: connect one right here. The message
	 * stays in the composer; once an agent is signed in the card asks whether to send it now.
	 */
	import { ChatActionCard } from "@yard/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import type { ChatActionsState } from "./chat-actions.svelte.ts";

	interface Props {
		state: ChatActionsState;
		/** The agent the message goes to is connected now. */
		ready: boolean;
		/** Its name, for "Claude Code is connected ✓". */
		agentName: string;
		/** The message waiting in the composer. */
		draft: string;
		sending?: boolean;
		/** Why the last "Send it now" did not send. */
		error?: string | null;
		onsend: () => void;
		ondismiss: () => void;
	}

	let { state, ready, agentName, draft, sending = false, error = null, onsend, ondismiss }: Props = $props();

	const quoted = $derived(draft.trim().length > 80 ? `${draft.trim().slice(0, 78)}…` : draft.trim());
	const actions = $derived(
		ready
			? [
					{ id: "dismiss", label: "Not now" },
					{ id: "send", label: "Send it now", primary: true, disabled: !draft.trim() },
				]
			: [...state.agentChoices.map((agent, i) => ({ id: `agent:${agent.provider}`, label: agent.name, primary: i === 0, title: `Sign in to ${agent.name}` })), { id: "agent-key", label: "Use an API key", menu: true }],
	);

	function act(id: string, anchor: HTMLElement) {
		if (id === "send") onsend();
		else if (id === "dismiss") ondismiss();
		else if (id === "agent-key") state.keyMenu = state.keyMenu ? null : anchor;
		else if (id.startsWith("agent:")) state.signIn(id.slice(6) as AgentProvider);
	}
</script>

<div data-chat-connect={ready ? "ready" : "offer"}>
	<ChatActionCard
		state={ready ? "connected" : "offer"}
		eyebrow={ready ? "AGENT CONNECTED" : "NO AGENT CONNECTED"}
		title={ready ? "Send your message now?" : "Connect an agent to chat"}
		text={ready ? (quoted ? `“${quoted}” is still in the composer.` : undefined) : "Messages are answered by your own agent account. Sign in to one, or use an API key. Your message stays in the composer."}
		connectedText={`${agentName} is connected ✓`}
		{error}
		{actions}
		busy={sending ? "send" : state.accounts.busy && state.connecting ? `agent:${state.connecting}` : null}
		onaction={act}
	/>
</div>
