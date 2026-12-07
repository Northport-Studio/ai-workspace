<script lang="ts">
	import { CONTINUE, investigationUi, type ContinueAs } from "#lib/workspace/investigation.svelte.ts";
	/*
	 * The cards under an agent's reply: a suggestion for the Yard team (a small form, then "Sent"), or a way to
	 * connect what is missing (a button to where it is set up, "Connected ✓" once it is there). An integration
	 * Yard does not have yet turns into a suggestion. Something the box lacks is a setting to change (a button to the
	 * workspace settings, for those who may change them) or a problem to tell the Yard team about. A spec card lists
	 * the blocks the agent named and opens "Create spec" filled in with its proposal; once a project is made from it,
	 * it says so and offers to make another. The apps an agent proposes share one card: "Configure apps" opens the dialog
	 * where each is looked at, changed and saved only on Confirm, to this project or the whole workspace. Every other
	 * card of a message is on its own.
	 */
	import { goto } from "$app/navigation";
	import ActionCard, { type ChatActionButton } from "./ActionCard.svelte";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import AppProposalsDialog from "./AppProposalsDialog.svelte";
	import { NeedsCard } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { SvelteSet } from "svelte/reactivity";
	import { needLabel, plural } from "@yard/shared";
	import type { ChatMessageDto } from "./chat.svelte.ts";
	import { actionKey, connectLabel, integrationName, type ChatAction, type AppAction, type ChatActionsState, type ConfigureAction, type ConnectAction, type MonitorAction, type SpecAction } from "./chat-actions.svelte.ts";

	interface Props {
		message: ChatMessageDto;
		state: ChatActionsState;
		/** False for viewers: the cards say what is offered, without buttons. */
		canAct: boolean;
		/** Kinds drawn elsewhere (a doc's chat draws its "next" cards itself). */
		skip?: readonly ChatAction["kind"][];
	}

	let { message, state, canAct, skip = [] }: Props = $props();

	const apps = $derived(state.apps);
	// A Needs card reads the project's runners and runs, and follows them while it shows.
	const hasNeeds = $derived(message.actions.some((action) => action.kind === "needs"));
	$effect(() => {
		if (!hasNeeds) return;
		return state.remote()?.watch();
	});
	const firstApp = $derived(message.actions.findIndex((action) => action.kind === "app"));
	const appCounts = $derived(apps.counts(message));
	/** The proposed apps by name, as the person has them now. */
	const appItems = $derived(message.actions.flatMap((action, index) => (action.kind === "app" ? [{ id: String(index), label: apps.draft(message, index, action).name || action.name }] : [])));

	/** What the apps card says while some wait: what happens next, and how far the person is. */
	function appsText(): string {
		const { total, saved, skipped, waiting } = appCounts;
		const intro = canAct ? "Look at each one, change what is wrong, and confirm or skip it. Nothing is saved before you confirm." : "Someone who can write in this chat can confirm them.";
		if (waiting === total) return intro;
		return `${intro}\n${[saved ? `${saved} saved` : "", skipped ? `${skipped} skipped` : "", `${waiting} waiting`].filter(Boolean).join(", ")}.`;
	}

	/** What the card says once every app has an answer. */
	function appsDoneText(): string {
		const { saved, skipped } = appCounts;
		if (!saved) return skipped === 1 ? "Skipped. Nothing was saved." : `All ${skipped} skipped. Nothing was saved.`;
		return `${plural(saved, "app")} saved${skipped ? `, ${skipped} skipped` : ""}.`;
	}

	const TEXT: Record<Exclude<ConnectAction["target"], "integration">, string> = {
		agent: "Chats and projects run with your own agent account: sign in once, or use an API key.",
		github: "Private repositories, pushes and pull requests then work as your GitHub account.",
		storage: "The organization's bucket keeps workspaces backed up, and readable while a computer is offline.",
		runner: "Workspaces and agents run on a computer: a machine of yours with Docker.",
	};

	/** "This could be a mod": Make a mod on the Mods page, filled in with it. Not now hides the card here. */
	const notNow = new SvelteSet<string>();
	function makeMod(action: Extract<ChatAction, { kind: "mod" }>, forWhom: "workspace" | "user"): void {
		const query = new URLSearchParams({ make: action.what, name: action.name, for: forWhom });
		void goto(`/${page.params.org}/w/${page.params.workspace}/mods?${query}`);
	}

	/** A suggestion's title and details as the agent wrote them; an integration's is a request for it. */
	const suggestion = (action: Exclude<ChatAction, SpecAction | ConfigureAction | AppAction | MonitorAction | Extract<ChatAction, { kind: "next" | "needs" | "mod" }>>): { title: string; summary: string; area?: "environment" } =>
		action.kind === "feedback"
			? { ...action, area: action.area ?? undefined }
			: { title: `Connect ${integrationName(action.integration)} to Yard`, summary: `${action.label ? `${action.label}. ` : ""}I asked the agent for something that needs ${integrationName(action.integration)}, and Yard cannot connect it yet.` };

	/** Actions that can become a suggestion, in order: the message counts what was sent from it the same way. */
	const suggestable = (action: ChatAction) => action.kind === "feedback" || (action.kind === "connect" && action.target === "integration");

	/** A spec card's text: the start of the instructions, then what the project gets. */
	function specText(action: SpecAction): string {
		const brief = action.instructions.trim();
		const what = [action.blocks.length ? plural(action.blocks.length, "block") : "", ...action.repos, action.files.length ? plural(action.files.length, "file") : ""].filter(Boolean).join(", ");
		return [brief.length > 160 ? `${brief.slice(0, 159).trimEnd()}…` : brief, what].filter(Boolean).join("\n");
	}

	type Project = NonNullable<ReturnType<ChatActionsState["project"]>>;

	function specButtons(created: string[], latest: Project | null | undefined): ChatActionButton[] {
		const open: ChatActionButton[] = latest ? [{ id: "open", label: "Open project", primary: true }] : [];
		if (!canAct || state.inProject) return open;
		return created.length ? [...open, { id: "create", label: "Create again…" }] : [{ id: "create", label: "Write spec…", primary: true }];
	}

	/** What a card that made projects says: the latest one by name, and how many there are. */
	function createdText(created: string[], latest: Project | null | undefined): string {
		const what = latest === null ? "The project created from this card was deleted" : latest ? `Project "${latest.title}" ${latest.closed ? "was closed" : "created"}` : "Project created";
		return created.length > 1 ? `${what}, ${created.length} projects created` : what;
	}

	function specAction(message: ChatMessageDto, index: number, action: SpecAction, id: string, latest: Project | null | undefined) {
		if (id === "open" && latest) return state.openProject(latest.id, latest.slug);
		if (id === "create") state.openSpec(message, index, action);
	}

	/** Why some named blocks were left out of the dialog. */
	function missingText(names: string[]): string {
		return `${names.map((n) => `\`${n}\``).join(", ")} ${names.length === 1 ? "is" : "are"} not on the workspace canvas, so the project will not get ${names.length === 1 ? "it" : "them"}.`;
	}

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
		{#if !skip.includes(action.kind)}
		{@const key = actionKey(message.id, index)}
		{@const nth = message.actions.slice(0, index).filter(suggestable).length}
		{@const asSuggestion = action.kind === "feedback" || (action.kind === "connect" && action.target === "integration" && (state.suggesting[key] || state.isSent(message, index, nth)))}
		<div class={action.kind === "app" && index !== firstApp ? "hidden" : undefined} data-chat-action-kind={action.kind} data-chat-action-target={action.kind === "connect" || action.kind === "configure" ? action.target : undefined}>
			{#if action.kind === "app"}
				<!-- However many apps a reply proposes, the chat has one card for them, where the first stood: they are looked at, changed and confirmed in the dialog. -->
				{#if index === firstApp}
					<ActionCard
						state={appCounts.waiting ? "offer" : "created"}
						eyebrow={appCounts.waiting ? "Set up apps" : "Apps set up"}
						title={appCounts.total === 1 ? "1 app proposed" : `${appCounts.total} apps proposed`}
						text={appCounts.waiting ? appsText() : undefined}
						items={appItems}
						createdText={appsDoneText()}
						actions={[{ id: "review", label: canAct ? (appCounts.waiting ? "Configure apps" : "Open apps") : "Show apps", primary: appCounts.waiting > 0 }]}
						onaction={() => apps.review(message)}
					/>
				{/if}
			{:else if action.kind === "monitor"}
				{@const monitors = state.monitors}
				{@const created = monitors.created(message, index)}
				{@const skipped = monitors.skipped(message, index)}
				<ActionCard
					state={created ? "created" : "offer"}
					eyebrow={monitors.eyebrow(action, created, skipped)}
					title={action.name}
					text={monitors.text(action)}
					items={monitors.items(action)}
					createdText={created ? "Created. It shows in Monitors and can go on the canvas." : undefined}
					error={monitors.error(message, index)}
					actions={monitors.buttons(message, index, canAct)}
					busy={monitors.busy === `${message.id}:${index}` ? "create" : null}
					onaction={(id) => void monitors.act(message, index, id)}
				/>
			{:else if action.kind === "spec"}
				{@const missing = state.missing[key] ?? []}
				{@const created = state.createdFor(message, index)}
				{@const latest = created.length ? state.project(created[created.length - 1]!) : undefined}
				<ActionCard
					state={created.length ? "created" : "offer"}
					eyebrow={created.length ? "Spec created" : "Write spec"}
					title={action.title}
					text={specText(action)}
					items={state.specBlocks(action)}
					onitem={(id) => state.showBlock(id)}
					createdText={createdText(created, latest)}
					error={missing.length ? missingText(missing) : null}
					actions={specButtons(created, latest)}
					onaction={(id) => specAction(message, index, action, id, latest)}
				/>
			{:else if action.kind === "needs"}
				<!-- What the project needs from a machine: the org's runners for it, read live (the need may have changed since). -->
				{@const remote = state.remote()}
				{#if remote}
					{@const needs = remote.needs}
					<NeedsCard
						label={needs?.needLabel ?? needLabel(action.need)}
						why={needs?.need?.why ?? action.need.why}
						metHere={needs?.metHere ?? false}
						runners={needs?.runners ?? []}
						chosenId={needs?.chosen?.id ?? null}
						runs={remote.runs}
						canAct={canAct && (needs?.canChoose ?? false)}
						loaded={remote.loaded}
						busy={remote.busy}
						error={remote.error}
						openRun={remote.openRun}
						log={remote.log}
						fileUrl={(path) => state.fileUrl(path)}
						onchoose={(id, scope) => void remote.choose(id, scope)}
						scope={remote.scope}
						onscope={(scope) => (remote.scope = scope)}
						onconnectmachine={() => void goto(state.connectMachineHref(page.url.href))}
						onprobe={(id) => void remote.probe(id)}
						oncancel={(id) => void remote.cancel(id)}
						ontogglelog={(id) => void remote.toggleLog(id)}
					/>
				{/if}
			{:else if action.kind === "configure"}
				<ActionCard
					state="offer"
					eyebrow="Change a setting"
					title={action.label}
					text={state.canManage ? action.text : `${action.text}\nA workspace owner or admin can change this.`}
					actions={canAct && state.canManage ? [{ id: "open", label: "Open settings", primary: true }] : []}
					onaction={() => state.configure(action)}
				/>
			{:else if action.kind === "next"}
				<!-- An investigation's "Suggested next step": the same three ways on as the bar over its tab, the suggested one first. -->
				{@const order = [...CONTINUE].sort((x, y) => Number(y.as === action.suggest) - Number(x.as === action.suggest))}
				<div class="contents" data-next-step={action.suggest}>
					<ActionCard
						state="offer"
						eyebrow="Suggested next step"
						title={action.title}
						text={action.why}
						error={investigationUi.error}
						actions={canAct && investigationUi.open ? order.map((item) => ({ id: item.as, label: item.label, primary: item.as === action.suggest })) : []}
						busy={investigationUi.busy?.split(":")[1] ?? null}
						onaction={(id) => void investigationUi.continueAs(id as ContinueAs, action.title)}
					/>
				</div>
			{:else if action.kind === "mod"}
				{#if !notNow.has(key)}
					<div class="contents" data-mod-suggest>
						<ActionCard
							state="offer"
							eyebrow="This could be a mod"
							title={action.name}
							text={canAct ? `${action.what}\nAn agent writes it as a draft; nothing is on before someone approves it.` : action.what}
							items={action.parts.map((part, i) => ({ id: String(i), label: part }))}
							actions={canAct ? [{ id: "make", label: "Make the mod", primary: true }, { id: "me", label: "Just for me" }, { id: "later", label: "Not now" }] : []}
							onaction={(id) => (id === "later" ? void notNow.add(key) : makeMod(action, id === "me" ? "user" : "workspace"))}
						/>
					</div>
				{/if}
			{:else if asSuggestion}
				{@const source = suggestion(action)}
				{@const environment = action.kind === "feedback" && action.area === "environment"}
				{@const draft = state.draft(key, source)}
				{@const sent = state.isSent(message, index, nth)}
				<ActionCard
					state={sent ? "sent" : canAct ? "form" : "offer"}
					eyebrow={environment ? "Missing in the environment" : sent ? "Suggested to the Yard team" : "Feedback"}
					title={sent ? draft.title : environment ? "Tell the Yard team what is missing" : "Suggest this to the Yard team"}
					text={!canAct ? "Someone who can write in this chat can send it." : environment ? "It goes to the people who build Yard, with your name, your email and the details of this workspace's computer, so they can add it. Add anything that helps." : "It goes to the people who build Yard, with your name and email. Add anything that helps."}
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
				<ActionCard
					state="offer"
					eyebrow="Not available yet"
					title={`${name} cannot be connected yet`}
					text={`Yard has no ${name} integration so far. Suggest it, and the Yard team hears that you need it.`}
					actions={canAct ? [{ id: "suggest", label: "Suggest it", primary: true }] : []}
					onaction={() => state.setSuggesting(key, true)}
				/>
			{:else if action.kind === "connect"}
				{@const connected = state.connected(action.target)}
				<ActionCard
					state={connected ? "connected" : "offer"}
					eyebrow="Connect"
					title={connectLabel(action)}
					text={connected ? undefined : TEXT[action.target as keyof typeof TEXT]}
					actions={connected || !canAct ? [] : action.target === "agent" ? agentButtons() : [{ id: "go", label: connectLabel(action), primary: true }]}
					busy={action.target === "agent" && state.accounts.busy ? `agent:${state.connecting}` : null}
					onaction={(id, anchor) => connectAction(action, id, anchor)}
				/>
			{/if}
		</div>
		{/if}
	{/each}
</div>

{#if apps.reviewing?.messageId === message.id}
	<AppProposalsDialog {apps} {message} index={apps.reviewing.index} {canAct} />
{/if}
