<script lang="ts">
	/*
	 * The cards under an agent's reply: a suggestion for the Yard team (a small form, then "Sent"), or a way to
	 * connect what is missing (a button to where it is set up, "Connected ✓" once it is there). An integration
	 * Yard does not have yet turns into a suggestion.
	 */
	import { goto } from "$app/navigation";
	import { ChatActionCard, type ChatActionButton } from "@yard/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import type { ChatMessageDto } from "./chat.svelte.ts";
	import { actionKey, connectLabel, integrationName, type ChatAction, type ChatActionsState, type ConnectAction } from "./chat-actions.svelte.ts";

	interface Props {
		message: ChatMessageDto;
		state: ChatActionsState;
		/** False for viewers: the cards say what is offered, without buttons. */
		canAct: boolean;
	}

	let { message, state, canAct }: Props = $props();

	const TEXT: Record<Exclude<ConnectAction["target"], "integration">, string> = {
		agent: "Chats and projects run with your own agent account: sign in once, or use an API key.",
		github: "Private repositories, pushes and pull requests then work as your GitHub account.",
		storage: "The organization's bucket keeps workspaces backed up, and readable while a runner is offline.",
		runner: "Workspaces and agents run on a runner: a machine of yours with Docker.",
	};

	/** A suggestion's title and details as the agent wrote them; an integration's is a request for it. */
	const suggestion = (action: ChatAction): { title: string; summary: string } =>
		action.kind === "feedback"
			? action
			: { title: `Connect ${integrationName(action.integration)} to Yard`, summary: `${action.label ? `${action.label}. ` : ""}I asked the agent for something that needs ${integrationName(action.integration)}, and Yard cannot connect it yet.` };

	/** Actions that can become a suggestion, in order: the message counts what was sent from it the same way. */
	const suggestable = (action: ChatAction) => action.kind === "feedback" || action.target === "integration";

	function agentButtons(): ChatActionButton[] {
		return [...state.agentChoices.map((agent, i) => ({ id: `agent:${agent.provider}`, label: agent.name, primary: i === 0, title: `Sign in to ${agent.name}` })), { id: "agent-key", label: "Use an API key", menu: true }];
	}

	function connectAction(action: ConnectAction, id: string, anchor: HTMLElement) {
		if (id.startsWith("agent:")) return state.signIn(id.slice(6) as AgentProvider);
		if (id === "agent-key") return void (state.keyMenu = state.keyMenu ? null : anchor);
		const href = state.href(action.target);
		if (href) void goto(href);
	}
</script>

<div class="flex flex-col gap-[8px]" data-chat-actions={message.actions.length}>
	{#each message.actions as action, index (index)}
		{@const key = actionKey(message.id, index)}
		{@const nth = message.actions.slice(0, index).filter(suggestable).length}
		{@const asSuggestion = action.kind === "feedback" || (action.kind === "connect" && action.target === "integration" && (state.suggesting[key] || state.isSent(message, index, nth)))}
		<div data-chat-action-kind={action.kind} data-chat-action-target={action.kind === "connect" ? action.target : undefined}>
			{#if asSuggestion}
				{@const source = suggestion(action)}
				{@const draft = state.draft(key, source)}
				{@const sent = state.isSent(message, index, nth)}
				<ChatActionCard
					state={sent ? "sent" : canAct ? "form" : "offer"}
					eyebrow={sent ? "SUGGESTED TO THE YARD TEAM" : "FEEDBACK"}
					title={sent ? draft.title : "Suggest this to the Yard team"}
					text={canAct ? "It goes to the people who build Yard, with your name and email. Add anything that helps." : "Someone who can write in this chat can send it."}
					formTitle={draft.title}
					formBody={draft.body}
					sending={state.sending === key}
					error={state.errors[key] ?? null}
					onformtitle={(title) => state.edit(key, source, { title })}
					onformbody={(body) => state.edit(key, source, { body })}
					onsend={() => void state.send(message, index, source)}
					oncancel={action.kind === "connect" ? () => state.setSuggesting(key, false) : undefined}
				/>
			{:else if action.kind === "connect" && action.target === "integration"}
				{@const name = integrationName(action.integration)}
				<ChatActionCard
					state="offer"
					eyebrow="NOT AVAILABLE YET"
					title={`${name} cannot be connected yet`}
					text={`Yard has no ${name} integration so far. Suggest it, and the Yard team hears that you need it.`}
					actions={canAct ? [{ id: "suggest", label: "Suggest it", primary: true }] : []}
					onaction={() => state.setSuggesting(key, true)}
				/>
			{:else if action.kind === "connect"}
				{@const connected = state.connected(action.target)}
				<ChatActionCard
					state={connected ? "connected" : "offer"}
					eyebrow="CONNECT"
					title={connectLabel(action)}
					text={connected ? undefined : TEXT[action.target as keyof typeof TEXT]}
					actions={connected || !canAct ? [] : action.target === "agent" ? agentButtons() : [{ id: "go", label: `${connectLabel(action)} →`, primary: true }]}
					busy={action.target === "agent" && state.accounts.busy ? `agent:${state.connecting}` : null}
					onaction={(id, anchor) => connectAction(action, id, anchor)}
				/>
			{/if}
		</div>
	{/each}
</div>
