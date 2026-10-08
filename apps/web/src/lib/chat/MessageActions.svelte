<script lang="ts">
	/*
	 * The cards under an agent's reply: a suggestion for the Yard team (a small form, then "Sent"), or a way to
	 * connect what is missing (a button to where it is set up, "Connected ✓" once it is there). An integration
	 * Yard does not have yet turns into a suggestion. Something the box lacks is a setting to change (a button to the
	 * workspace settings, for those who may change them) or a problem to tell the Yard team about. A spec card lists
	 * the blocks the agent named and opens "Create spec" filled in with its proposal; once a project is made from it,
	 * it says so and offers to make another. Each card of a message is on its own.
	 */
	import { goto } from "$app/navigation";
	import { ChatActionCard, type ChatActionButton } from "@yard/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import type { ChatMessageDto } from "./chat.svelte.ts";
	import { actionKey, connectLabel, integrationName, knownIntegration, type ChatAction, type ChatActionsState, type ConfigureAction, type ConnectAction, type SpecAction } from "./chat-actions.svelte.ts";

	interface Props {
		message: ChatMessageDto;
		state: ChatActionsState;
		/** False for viewers: the cards say what is offered, without buttons. */
		canAct: boolean;
	}

	let { message, state, canAct }: Props = $props();

	const TEXT: Record<ConnectAction["target"], string> = {
		integration: "Connect it with an API key under Integrations. The key is sealed on the server; agents and browsers never see it.",
		agent: "Chats and projects run with your own agent account: sign in once, or use an API key.",
		github: "Private repositories, pushes and pull requests then work as your GitHub account.",
		storage: "The organization's bucket keeps workspaces backed up, and readable while a runner is offline.",
		runner: "Workspaces and agents run on a runner: a machine of yours with Docker.",
	};

	/** A suggestion's title and details as the agent wrote them; an integration's is a request for it. */
	const suggestion = (action: Exclude<ChatAction, SpecAction | ConfigureAction>): { title: string; summary: string; area?: "environment" } =>
		action.kind === "feedback"
			? action
			: { title: `Connect ${integrationName(action.integration)} to Yard`, summary: `${action.label ? `${action.label}. ` : ""}I asked the agent for something that needs ${integrationName(action.integration)}, and Yard cannot connect it yet.` };

	/** Actions that can become a suggestion, in order: the message counts what was sent from it the same way. */
	const suggestable = (action: ChatAction) => action.kind === "feedback" || (action.kind === "connect" && action.target === "integration" && !knownIntegration(action.integration));

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

	/** A spec card's text: the start of the instructions, then what the project gets. */
	function specText(action: SpecAction): string {
		const brief = action.instructions.trim();
		const what = [action.blocks.length ? plural(action.blocks.length, "block") : "", ...action.repos, action.files.length ? plural(action.files.length, "file") : ""].filter(Boolean).join(" · ");
		return [brief.length > 160 ? `${brief.slice(0, 159).trimEnd()}…` : brief, what].filter(Boolean).join("\n");
	}

	type Project = NonNullable<ReturnType<ChatActionsState["project"]>>;

	function specButtons(created: string[], latest: Project | null | undefined): ChatActionButton[] {
		const open: ChatActionButton[] = latest ? [{ id: "open", label: "Open project →", primary: true }] : [];
		if (!canAct || state.inProject) return open;
		return created.length ? [...open, { id: "create", label: "Create again…" }] : [{ id: "create", label: "Create spec…", primary: true }];
	}

	/** What a card that made projects says: the latest one by name, and how many there are. */
	function createdText(created: string[], latest: Project | null | undefined): string {
		const what = latest === null ? "The project created from this card was deleted" : latest ? `Project "${latest.title}" ${latest.closed ? "was closed" : "created"}` : "Project created";
		return created.length > 1 ? `${what} · ${created.length} projects created` : what;
	}

	function specAction(message: ChatMessageDto, index: number, action: SpecAction, id: string, latest: Project | null | undefined) {
		if (id === "open" && latest) return state.openProject(latest.id, latest.slug);
		if (id === "create") state.openSpec(message, index, action);
	}

	/** Why some named blocks were left out of the dialog. */
	function missingText(missing: number, named: number): string {
		const which = missing === named ? (named === 1 ? "The named block is" : "The named blocks are") : `${plural(missing, "named block")} ${missing === 1 ? "is" : "are"}`;
		return `${which} not on the workspace canvas, so the dialog leaves ${missing === 1 ? "it" : "them"} out.`;
	}

	function agentButtons(): ChatActionButton[] {
		return [...state.agentChoices.map((agent, i) => ({ id: `agent:${agent.provider}`, label: agent.name, primary: i === 0, title: `Sign in to ${agent.name}` })), { id: "agent-key", label: "Use an API key", menu: true }];
	}

	function connectAction(action: ConnectAction, id: string, anchor: HTMLElement) {
		if (id.startsWith("agent:")) return state.signIn(id.slice(6) as AgentProvider);
		if (id === "agent-key") return void (state.keyMenu = state.keyMenu ? null : anchor);
		const href = state.href(action.target, action.integration);
		if (href) void goto(href);
	}
</script>

<div class="flex flex-col gap-[8px]" data-chat-actions={message.actions.length}>
	{#each message.actions as action, index (index)}
		{@const key = actionKey(message.id, index)}
		{@const nth = message.actions.slice(0, index).filter(suggestable).length}
		{@const asSuggestion = action.kind === "feedback" || (action.kind === "connect" && action.target === "integration" && !knownIntegration(action.integration) && (state.suggesting[key] || state.isSent(message, index, nth)))}
		<div data-chat-action-kind={action.kind} data-chat-action-target={action.kind === "connect" || action.kind === "configure" ? action.target : undefined}>
			{#if action.kind === "spec"}
				{@const missing = state.missing[key] ?? 0}
				{@const created = state.createdFor(message, index)}
				{@const latest = created.length ? state.project(created[created.length - 1]!) : undefined}
				<ChatActionCard
					state={created.length ? "created" : "offer"}
					eyebrow={created.length ? "SPEC CREATED" : "CREATE SPEC"}
					title={action.title}
					text={specText(action)}
					items={state.specBlocks(action)}
					onitem={(id) => state.showBlock(id)}
					createdText={createdText(created, latest)}
					error={missing ? missingText(missing, action.blocks.length) : null}
					actions={specButtons(created, latest)}
					onaction={(id) => specAction(message, index, action, id, latest)}
				/>
			{:else if action.kind === "configure"}
				<ChatActionCard
					state="offer"
					eyebrow="CHANGE A SETTING"
					title={action.label}
					text={state.canManage ? action.text : `${action.text}\nA workspace owner or admin can change this.`}
					actions={canAct && state.canManage ? [{ id: "open", label: "Open settings →", primary: true }] : []}
					onaction={() => state.configure(action)}
				/>
			{:else if asSuggestion}
				{@const source = suggestion(action)}
				{@const environment = action.kind === "feedback" && action.area === "environment"}
				{@const draft = state.draft(key, source)}
				{@const sent = state.isSent(message, index, nth)}
				<ChatActionCard
					state={sent ? "sent" : canAct ? "form" : "offer"}
					eyebrow={environment ? "MISSING IN THE ENVIRONMENT" : sent ? "SUGGESTED TO THE YARD TEAM" : "FEEDBACK"}
					title={sent ? draft.title : environment ? "Tell the Yard team what is missing" : "Suggest this to the Yard team"}
					text={!canAct ? "Someone who can write in this chat can send it." : environment ? "It goes to the people who build Yard, with your name, your email and the details of this workspace's runner, so they can add it. Add anything that helps." : "It goes to the people who build Yard, with your name and email. Add anything that helps."}
					formTitle={draft.title}
					formBody={draft.body}
					sending={state.sending === key}
					error={state.errors[key] ?? null}
					onformtitle={(title) => state.edit(key, source, { title })}
					onformbody={(body) => state.edit(key, source, { body })}
					onsend={() => void state.send(message, index, source)}
					oncancel={action.kind === "connect" ? () => state.setSuggesting(key, false) : undefined}
				/>
			{:else if action.kind === "connect" && action.target === "integration" && !knownIntegration(action.integration)}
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
				{@const connected = state.connected(action.target, action.integration)}
				<ChatActionCard
					state={connected ? "connected" : "offer"}
					eyebrow="CONNECT"
					title={connectLabel(action)}
					text={connected ? undefined : TEXT[action.target]}
					actions={connected || !canAct ? [] : action.target === "agent" ? agentButtons() : [{ id: "go", label: `${connectLabel(action)} →`, primary: true }]}
					busy={action.target === "agent" && state.accounts.busy ? `agent:${state.connecting}` : null}
					onaction={(id, anchor) => connectAction(action, id, anchor)}
				/>
			{/if}
		</div>
	{/each}
</div>
