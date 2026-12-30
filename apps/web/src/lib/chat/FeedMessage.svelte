<script lang="ts" module>
	import type { Snippet } from "svelte";
	import type { Together } from "./together.svelte.ts";
	import type { CrewState } from "#lib/crew/crew.svelte.ts";
	import type { ChatController, ChatMessageDto } from "./chat.svelte.ts";

	/** Agents working together: their cards, and what can be done with them (see `ChatFeed`). */
	export type FeedTogether = { state: Together; crew: CrewState; controller: (id: string) => ChatController; onopen: (chatId: string) => void; canAct: boolean; firstAgent: string };
	/** What the feed puts under a message: its cards (see `ChatFeed`). */
	export type MessageSnippet = Snippet<[ChatMessageDto]>;
</script>

<script lang="ts">
	/* One message of the chat feed: the person's, a line from Yard, or the agent's reply with its steps, cards and error. */
	import { stripChatActions, stripChatQuestions, stripChatSteps } from "@yard/shared/chat";
	import { AgentLogo, AgentMessageCard, Banner, Button, ChatActivity, ChatMessage, Composer, costText, DragHandle, FindingsTable, Icon, Menu, MenuItem, MessageMentions, ModelTag, QuestionsCard, refsOfDrop, RemoteSessionCard, resourceDrag, StepsCard, SubagentList, tokensText } from "@yard/shared/ui";
	import { AGENT_CATALOG } from "@yard/shared/contract";
	import { openAccount } from "#lib/account/tabs.ts";
	import type { VaultFix } from "#lib/runners/settings-param.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { currentTime } from "#lib/workspace/clock.svelte.ts";
	import { agentName } from "./agent-choice.svelte.ts";
	import AgentReply from "./AgentReply.svelte";
	import SecondOpinion from "./SecondOpinion.svelte";
	import { activityLines, activitySummary, clockTime, completedAgents, fileName, gitTone, mainSteps, type TurnTests } from "./feed.ts";
	import type { RenderOptions } from "./markdown.ts";
	import type { messageMentions } from "./message-mentions.ts";
	import type { OptionPictures } from "./option-pictures.svelte.ts";
	import { turnImages } from "./turn-images.ts";

	interface Props {
		chat: ChatController;
		message: ChatMessageDto;
		/** The signed-in person's id: their own messages carry no name. */
		me: string;
		/** In a doc's chat column (see `ChatFeed`). */
		docs: boolean;
		/** How many people wrote in this chat: with more than one, every message says whose it is, yours included. */
		writers: number;
		/** A person's message: its mentions as chips, and what it was sent with as a grouped row. */
		sentWith: (message: ChatMessageDto) => ReturnType<typeof messageMentions>;
		together: FeedTogether | null;
		/** This is the last agent reply: a failed one offers Retry, and "Ask another agent" goes under it. */
		isLast: boolean;
		canRetry: boolean;
		/** The message whose questions are open. */
		asking: boolean;
		/** Its tool steps are expanded. */
		expanded: boolean;
		ontoggle: () => void;
		/** Its remote session's details are open. */
		remoteOpen: boolean;
		onremotetoggle: () => void;
		/** Tinted for a moment after a jump. */
		tinted: boolean;
		/** The tests its turn ran: how the last one came out. */
		turnTests: (message: ChatMessageDto) => TurnTests | null;
		onanswer: () => void;
		pictures: OptionPictures | null;
		fileHref?: (text: string) => string | null;
		fileSrc?: (path: string) => string | null;
		githubPill?: RenderOptions["githubPill"];
		referencePill?: RenderOptions["referencePill"];
		referenceChip?: RenderOptions["referenceChip"];
		actions?: MessageSnippet;
		after?: MessageSnippet;
		filed?: MessageSnippet;
		actionCards?: MessageSnippet;
		memoryHref: string | null;
		runnerOnline: boolean;
		onsignin?: (provider: string | null, accountId: string | null) => void;
		signedIn?: (provider: string | null, accountId: string | null) => boolean;
		vaultFix?: (runnerId: string | null) => VaultFix | null;
		oncopyvault?: (link: string) => void;
		updateHref?: (runnerId: string | null) => string | null;
		onsaveview?: (source: Record<string, unknown>) => void;
	}

	let { chat, message, me, docs, writers, sentWith, together, isLast, canRetry, asking, expanded, ontoggle, remoteOpen, onremotetoggle, tinted, turnTests, onanswer, pictures, fileHref, fileSrc, githubPill, referencePill, referenceChip, actions, after, filed, actionCards, memoryHref, runnerOnline, onsignin, signedIn, vaultFix, oncopyvault, updateHref, onsaveview }: Props = $props();

	let askAnchor = $state<HTMLElement | null>(null); // ui-state: the ask menu is open, hanging from this element
	/** When the pointer last came to rest on the message: its "5m ago" is read then, not when the feed was drawn. */
	let hoveredAt = $state(Date.now()); // ui-state: when the pointer last rested on the message
	const now = $derived(currentTime());

	/** A monitor named as context by its own id (not a block) says what it is: "Flow: Sign in". */
	const MONITOR_KIND: Record<string, string> = { flow: "Flow: ", cron: "Cron monitor: ", environment: "Environment: " };
	const contextName = (ref: { id: string; type: string; title: string }) => `${ref.id.startsWith("blk_") ? "" : (MONITOR_KIND[ref.type] ?? "")}${ref.title}`;
	const fullTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
	/** "3.2k tokens, $0.04": what the reply's turn used, shown while the pointer rests on the reply. */
	function turnUsageText(): string | null {
		const used = message.turnUsage;
		if (!used) return null;
		const tokens = used.inputTokens + used.outputTokens + used.cacheReadTokens + used.cacheWriteTokens;
		if (!tokens && used.costUsd === null) return null;
		return [`${tokensText(tokens)} tokens`, `${tokensText(used.inputTokens)} in, ${tokensText(used.outputTokens)} out`, used.costUsd !== null ? costText(used.costUsd) : null].filter(Boolean).join(", ");
	}
	const drag = $derived(resourceDrag({ kind: "message", id: `${chat.id}#${message.id}`, label: message.text.slice(0, 40) || "Message" }, undefined, { text: message.text.split("\n").map((line) => `> ${line}`).join("\n") }));
	const openSubagent = (id: string) => (chat.openSubagent = id);
	/** The agents that have ended are listed on their own, over the feed: the feed shows only the ones that run. */
	const openCompleted = () => (chat.completedOpen = true);
</script>

{#if message.role === "user"}
	{@const mentioned = sentWith(message)}
	{#if docs && message.context.some((c) => c.type === "doc")}
		<!-- A doc's chat: what the composer sent it with, in a word; the context is the doc and what it places. -->
		<p class="m-0 flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-from-composer title={`Context: ${message.context.map(contextName).join(", ")}`}>
			<Icon name="message-square" size={12} />Asked<span class="flex-1"></span>from the composer · {message.context.filter((c) => c.type === "doc").map((c) => c.title).join(", ")}
		</p>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions (only reads when the time is shown) -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="group/sent relative" tabindex="0" aria-keyshortcuts="Alt+A" data-resource-item={drag["data-resource-item"]} data-chat-message="user" data-chat-turn={message.id} data-chat-turn-tinted={tinted ? "" : undefined} data-chat-steered={message.steered ? "" : undefined} data-chat-message-via={message.via} onpointerenter={() => (hoveredAt = Date.now())}>
		<DragHandle class="-left-4" {drag} />
		<ChatMessage role="user" text={message.text} parts={mentioned.parts} author={message.author && (message.author.id !== me || writers > 1) ? (message.author.id === me ? "You" : message.author.name) : undefined} authorId={message.author?.id} via={message.via} />
		<span class="absolute -bottom-[11px] right-0 text-(length:--text-sm)/(--lh) text-(--text-2) opacity-0 transition-opacity duration-100 group-hover/sent:opacity-100" title={fullTime(message.createdAt)} data-chat-sent-at>{relativeTime(message.createdAt, hoveredAt)}</span>
		{#if mentioned.groups.length}<div class="mt-1"><MessageMentions groups={mentioned.groups} /></div>{/if}
	</div>
	{#if message.fromProject}
		<div data-chat-from-project={message.fromProject.slug}>
			<ChatMessage role="log" time={clockTime(message.createdAt)} tone="accent" text="From {message.fromProject.title}, sent by its agent" href={message.fromProject.href} linkLabel="Open project" />
		</div>
	{/if}
	{#if message.fromChat}
		<div data-chat-from-chat={message.fromChat.chatId}>
			<ChatMessage role="log" time={clockTime(message.createdAt)} tone="accent" text="From the chat “{message.fromChat.title}”, sent by its agent" />
		</div>
	{/if}
	{#if message.steered}
		<ChatMessage role="log" time={clockTime(message.createdAt)} tone="accent" text="Steered: the agent read it mid-turn" />
	{/if}
{:else if message.role === "system" && message.secondOpinion && together}
	<SecondOpinion together={together.state} parent={chat} child={together.controller(message.secondOpinion.chatId)} stage={message.secondOpinion.state} first={together.firstAgent} {fileHref} {fileSrc} />
{:else if message.role === "system" && message.remoteSession && together}
	{@const session = message.remoteSession}
	<div class="flex w-full min-w-0" data-chat-message="system" data-chat-remote-session={session.chatId}>
		<RemoteSessionCard
			{session}
			expanded={remoteOpen}
			busy={together.state.busy === `stop:${session.chatId}`}
			ontoggle={onremotetoggle}
			onstop={together.canAct ? () => void together.state.stop(session.chatId) : undefined}
			onopen={() => together.onopen(session.chatId)}
		/>
	</div>
{:else if message.role === "system"}
	<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]" data-chat-message="system" data-chat-message-via={message.via} data-chat-git={message.git?.kind} data-chat-load={message.load?.state} data-chat-usage={message.usage ? (message.usage.held ? "held" : "resumed") : undefined} data-chat-memory={message.memory ? "" : undefined} data-chat-follow-up={message.followUp?.slug} data-chat-sent-to={message.sentTo?.slug}>
		<ChatMessage
			role="log"
			time={clockTime(message.createdAt)}
			text={message.text}
			tone={message.git ? gitTone(message.git.kind) : message.memory ? "red" : message.resources ? "accent" : message.load?.state === "queued" || message.usage?.held ? "accent" : "muted"}
			via={message.via}
			href={message.git?.url ?? message.followUp?.href ?? message.sentTo?.href}
			linkLabel={message.git?.number ? `#${message.git.number}` : message.followUp || message.sentTo ? "Open project" : undefined}
		/>
		{#if message.memory && memoryHref}
			<a class="inline-flex min-h-6 items-center text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" href={memoryHref} title="How much memory each container of this workspace may use" data-chat-raise-memory>Raise memory limit</a>
		{:else if message.resources && memoryHref}
			<a class="inline-flex min-h-6 items-center text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" href={memoryHref} title="The CPU, memory and /dev/shm this project's box gets" data-chat-box-resources>Resources</a>
		{/if}
		{#if actions && (message.actions?.length ?? 0) > 0}
			<!-- A card Yard itself posted (the Needs card of remote runs), under its line. -->
			<div class="w-full pt-1">{@render actions(message)}</div>
		{/if}
		{#if message.handoff}<span class="hidden" data-chat-handoff={message.handoff.to}></span>{/if}
		{#if message.crewFallthrough}<span class="hidden" data-chat-fallthrough={message.crewFallthrough.to}></span>{/if}
		{#if message.turnLimit !== undefined}<span class="hidden" data-chat-turn-limit={message.turnLimit}></span>{/if}
		{#if (message.actionVersion || message.actionRun) && actionCards}<div class="flex w-full min-w-0 max-w-[560px] flex-col">{@render actionCards(message)}</div>{/if}
		{#if message.childChat && together}<button type="button" class="min-h-6 border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" data-chat-child={message.childChat.chatId} onclick={() => together.onopen(message.childChat!.chatId)}>Open {message.childChat.title}</button>{/if}
		{#if message.usage?.held && chat.mine && together?.crew.settings?.crewNoOneLeft === "ask"}
			<span class="flex flex-wrap items-center gap-1.5" data-chat-held-choose>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Nobody is left on the list. Give it to:</span>
				{#each together.crew.agents.filter((agent) => agent.enabled) as agent (agent.id)}
					<button type="button" class="inline-flex h-7 items-center gap-1.5 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-held-agent={agent.name} onclick={() => chat.id && void together.state.chooseHeld(chat.id, agent.id)}><AgentLogo provider={agent.provider} size={14} />{agent.name}</button>
				{/each}
			</span>
		{/if}
		{#if message.usage?.held && chat.mine}
			<button type="button" class="min-h-6 cursor-pointer border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg disabled:cursor-default disabled:opacity-60" disabled={chat.resuming} title="Usage is available again: put the waiting messages back in the queue" data-chat-resume onclick={() => void chat.resumeUsage()}>{chat.resuming ? "Resuming…" : "Resume"}</button>
		{/if}
	</div>
{:else}
	{#if message.agent}
		{@const entry = AGENT_CATALOG.find((one) => one.provider === message.agent?.provider)}
		<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-agent-tag={message.agent.provider}>
			<ModelTag provider={message.agent.provider} name={together?.crew.agents.find((one) => one.id === message.workspaceAgentId)?.name ?? agentName(message.agent.provider, entry?.name)} model={entry?.models.find((one) => one.id === message.agent?.model)?.name ?? message.agent.model} effort={message.effort} />
		</div>
		{#if message.ruleId && together?.crew.rules.some((rule) => rule.id === message.ruleId)}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-from-rule>From the rule {together.crew.rules.find((rule) => rule.id === message.ruleId)?.name}</p>
		{/if}
	{/if}
	{#if message.fromAgentId && together}
		{@const of = (id: string | null | undefined) => together.crew.agents.find((one) => one.id === id)}
		<AgentMessageCard from={{ provider: of(message.fromAgentId)?.provider ?? "", name: of(message.fromAgentId)?.name ?? "An agent" }} to={{ provider: of(message.toAgentId)?.provider ?? "", name: of(message.toAgentId)?.name ?? "the agents here" }}>
			<AgentReply text={message.text} {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} version={message.id} {onsaveview} />
			{#snippet attachments()}
				{#each message.attachments as path, i (i)}<span class="inline-flex h-7 max-w-full items-center rounded-(--r-2) border border-line bg-(--panel) px-2 font-mono text-(length:--text-sm)/(--lh) text-fg" data-agent-attachment={path}><span class="min-w-0 truncate">{fileName(path)}</span></span>{/each}
			{/snippet}
		</AgentMessageCard>
	{/if}
	{#if !(message.fromAgentId && together) && stripChatSteps(stripChatActions(stripChatQuestions(message.text)))}
		{@const used = turnUsageText()}
		<!-- svelte-ignore a11y_no_static_element_interactions (only reads when the time is shown) -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="group/reply relative" tabindex="0" aria-keyshortcuts="Alt+A" data-resource-item={drag["data-resource-item"]} data-chat-message="agent" onpointerenter={() => (hoveredAt = Date.now())}>
			<DragHandle class="-left-4" {drag} />
			<AgentReply text={message.text} {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} moreImages={fileHref ? turnImages(message.text, message.activity) : undefined} version={message.id} {onsaveview} />
			<span class="absolute -bottom-[11px] right-0 text-(length:--text-sm)/(--lh) text-(--text-2) opacity-0 transition-opacity duration-100 group-hover/reply:opacity-100 [@media(hover:none)]:opacity-100" title={fullTime(message.createdAt)} data-chat-turn-usage>{[relativeTime(message.createdAt, hoveredAt), used].filter(Boolean).join(" · ")}</span>
		</div>
	{/if}
	{#if message.steps?.length && together}
		{@const steps = together.state.stepsOf(message.id, message.steps)}
		<StepsCard {steps} agents={[{ value: "", label: "By the rule" }, ...together.crew.agents.filter((one) => one.enabled).map((one) => ({ value: one.name, label: one.name }))]} canEdit={together.canAct && chat.mine} busy={together.state.busy === `steps:${message.id}`} onchange={(next) => together.state.editSteps(message.id, next)} onstart={() => chat.id && void together.state.startSteps(chat.id, message.id, steps)} onopen={(id) => together.onopen(id)} onstop={(id) => void together.state.stop(id)} />
	{/if}
	{#if message.findings?.length && together}
		{@const threads = (message.steps ?? []).flatMap((step) => (step.chatId ? [step.chatId] : []))}
		<FindingsTable
			findings={message.findings.map((row) => {
				const who = together.crew.agents.find((one) => one.name === row.by);
				return { finding: row.finding, by: row.by ? [{ provider: who?.provider ?? "", name: row.by }] : [], verdict: row.verdict, where: row.path ? `${row.path.split("/").pop()}${row.line ? `:${row.line}` : ""}` : undefined, note: row.note };
			})}
			threads={threads.length}
			onthreads={threads.length ? () => together.onopen(threads[0]!) : undefined}
			onfix={together.canAct && chat.mine ? () => void chat.send(`Fix what the review confirmed:\n${message.findings!.filter((row) => row.verdict === "confirmed").map((row) => `- ${row.finding}${row.path ? ` (${row.path}${row.line ? `:${row.line}` : ""})` : ""}`).join("\n")}`) : undefined}
		/>
	{/if}
	{#if together?.canAct && chat.mine && !chat.running && message.agent && !message.fromAgentId && isLast}
		<div class="flex flex-col gap-2" data-chat-ask-another>
			<button type="button" class="inline-flex h-8 w-fit items-center gap-1.5 rounded-(--r-2) border border-line-strong bg-(--panel) px-2.5 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" data-ask-another onclick={(event) => (askAnchor = askAnchor ? null : event.currentTarget)}><Icon name="user" size={14} />Ask another agent</button>
			{#if together.state.asking?.messageId === message.id}
				<Composer variant="question" value={together.state.asking.text} rows={2} placeholder="Only to {together.crew.agents.find((one) => one.id === together.state.asking?.agentId)?.name}: what should it look at?" canSend={!!together.state.asking.text.trim() && !together.state.busy} oninput={(value) => (together.state.asking!.text = value)} onsend={() => chat.id && void together.state.ask(chat.id)} ariaLabel="Ask another agent" sendLabel="Ask" enterSends data={{ "data-ask-text": "" }} />
			{/if}
		</div>
		{#if askAnchor}
			<Menu anchor={askAnchor} placement="top-start" width={240} label="Ask another agent" onclose={() => (askAnchor = null)}>
				{#each together.crew.agents.filter((one) => one.enabled) as agent (agent.id)}
					<MenuItem onselect={() => ((askAnchor = null), (together.state.asking = { messageId: message.id, seq: message.seq, agentId: agent.id, text: "" }))}>
						{#snippet leading()}<AgentLogo provider={agent.provider} size={16} />{/snippet}
						<span class="truncate" data-ask-agent={agent.name}>{agent.name}</span>
					</MenuItem>
				{/each}
			</Menu>
		{/if}
	{/if}
	{#if (message.subagents?.length ?? 0) > 0}
		<div data-chat-subagents><SubagentList subagents={[]} {now} completed={completedAgents(message.subagents ?? [])} oncompleted={openCompleted} onopen={openSubagent} /></div>
	{/if}
	{#if message.activity.some((step) => !step.parent)}
		{@const steps = mainSteps(message.activity, message.subagents, fileHref, fileSrc)}
		<div data-chat-activity>
			<ChatActivity {steps} running={false} summary={activitySummary(steps, turnTests(message))} lines={activityLines(steps)} open={expanded} {ontoggle} onopen={openSubagent} />
		</div>
	{/if}
	{#if filed && message.filed?.items.length}
		{@render filed(message)}
	{/if}
	{#if actions && (message.actions?.length ?? 0) > 0}
		{@render actions(message)}
	{/if}
	{#if after && message.role === "agent"}
		{@render after(message)}
	{/if}
	{#if message.cancelled}
		{#if docs}
			{@const steps = message.activity.filter((step) => !step.parent)}
			{@const changed = steps.some((step) => step.kind === "edit")}
			<div class="flex items-center gap-2 rounded-(--r-2) border border-line bg-(--panel) px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-stopped="doc">
				<span class="size-3 flex-none rounded-(--r-2) border-2 border-(--text-2)" aria-hidden="true"></span>
				<span class="min-w-0 flex-1">You stopped it after {steps.length} step{steps.length === 1 ? "" : "s"}. {changed ? "What it changed so far stays." : "Nothing was changed."}</span>
				{#if chat.mine && !chat.live}<Button size="sm" variant="ghost" onclick={() => void chat.send("Continue where you stopped.")}><Icon name="play" size={12} />Continue</Button>{/if}
			</div>
		{:else}
			<div data-chat-stopped><ChatMessage role="log" time={clockTime(message.createdAt)} text="Stopped" /></div>
		{/if}
	{/if}
	{#if message.error}
		{@const resumable = !!message.error.interrupted && canRetry && isLast}
		{@const provider = message.agent?.provider ?? null}
		{@const accountId = message.error.accountId ?? null}
		{@const fixed = !!message.error.auth && !!signedIn?.(provider, accountId)}
		{@const vault = message.error.code === "vault_missing" ? (vaultFix?.(message.error.runnerId ?? null) ?? null) : null}
		{@const outdated = message.error.code === "runner_outdated" ? (updateHref?.(message.error.runnerId ?? null) ?? null) : null}
		<div data-chat-error={message.error.auth ? (fixed ? "auth-fixed" : "auth") : message.error.code === "vault_missing" ? "vault" : "failed"} data-chat-interrupted={message.error.interrupted ? "" : undefined}>
			<Banner tone={fixed ? "info" : "red"}>
				{fixed ? "Signed in again." : message.error.auth ? "The agent account needs signing in again." : message.error.code === "vault_missing" ? "The computer can't open this organization's secrets." : docs ? `Couldn't finish: ${message.error.message}` : "The agent stopped with an error."}
				{#if message.error.code === "vault_missing"}
					<span class="mt-[2px] block break-words text-(length:--text-sm)/(--lh)">{message.error.message}</span>
					{#if vault && !vault.admin}<span class="mt-[4px] block text-(length:--text-sm)/(--lh)" data-chat-vault-admin-only>Only an org admin can approve it. Send them the link.</span>{/if}
				{:else if outdated}<span class="mt-[2px] block break-words text-(length:--text-sm)/(--lh)">{message.error.message}</span>
				{:else if fixed}<span class="mt-[2px] block text-(length:--text-sm)/(--lh)">{canRetry && isLast ? "Try again sends the message once more." : "The next message runs with it."}</span>
				{:else if !docs || message.error.auth}<span class="mt-[2px] block break-words font-mono text-(length:--text-sm)/(--lh)">{message.error.message}</span>{/if}
				{#if resumable}
					<span class="mt-[4px] block text-(length:--text-sm)/(--lh)" data-chat-resume-hint>{runnerOnline ? "Resume picks up where the agent left off." : "Resume starts when the computer is back."}</span>
				{/if}
				{#if vault || outdated}
					<span class="mt-[8px] flex flex-wrap items-center gap-[6px]" data-chat-error-fix>
						{#if vault?.admin}<span data-chat-vault-approve><Button size="sm" variant="primary" href={vault.href}>Approve vault access</Button></span>
						{:else if vault}<span data-chat-vault-copy><Button size="sm" variant="secondary" onclick={() => oncopyvault?.(vault.link)}><Icon name="copy" size={14} />Copy link for an admin</Button></span>{/if}
						{#if outdated}<span data-chat-runner-update><Button size="sm" variant="secondary" href={outdated}>Update the computer</Button></span>{/if}
						{#if canRetry && isLast}<span data-chat-retry><Button size="sm" variant={vault?.admin ? "secondary" : "ghost"} loading={chat.retrying} onclick={() => void chat.retry()}>Retry</Button></span>{/if}
					</span>
				{/if}
				{#snippet action()}
					{#if vault || outdated}
						<!-- Its buttons sit under the text (below), so the text keeps the banner's width. -->
					{:else if fixed}
						{#if canRetry && isLast}<span data-chat-retry><Button size="sm" variant="secondary" loading={chat.retrying} onclick={() => void chat.retry()}>Try again</Button></span>{/if}
					{:else if message.error?.auth}
						{#if onsignin}<span data-chat-sign-in><Button size="sm" variant="secondary" onclick={() => onsignin(provider, accountId)}>Sign in again</Button></span>
						{:else}<span data-chat-sign-in><Button size="sm" variant="secondary" onclick={() => void openAccount("agents")}>Sign in again</Button></span>{/if}
					{:else if resumable}
						<span data-chat-retry><Button size="sm" variant="ghost" disabled={chat.resumingTurn} loading={chat.retrying} onclick={() => void chat.retry()}>Retry</Button></span>
						<span data-chat-resume-turn><Button size="md" variant="secondary" disabled={chat.retrying} loading={chat.resumingTurn} onclick={() => void chat.resumeInterrupted()}>Resume</Button></span>
					{:else if canRetry && isLast}<span data-chat-retry><Button size="sm" variant="secondary" loading={chat.retrying} onclick={() => void chat.retry()}>Retry</Button></span>{/if}
				{/snippet}
			</Banner>
		</div>
	{/if}
	{#if asking}
		<div data-chat-questions={chat.answeredFor === message.id ? "answered" : "open"}>
			<QuestionsCard
				questions={message.questions}
				answers={chat.answers}
				note={chat.note}
				answered={chat.answeredFor === message.id && !chat.answering}
				busy={chat.answering}
				onanswer={(id, value) => chat.setAnswer(id, value)}
				onnote={(value) => chat.setNote(value)}
				onsubmit={onanswer}
				ondecide={() => {
					chat.decideForMe(message.questions);
					onanswer();
				}}
				picture={pictures ? (media) => pictures.picture(media) : undefined}
				attached={chat.questionFiles}
				onattachfiles={(question, files) => chat.attachToQuestion(question, files)}
				ondropref={(question, data) => {
					const refs = refsOfDrop(data);
					if (!refs.length) return;
					for (const ref of refs) chat.dropped = chat.dropped.some((item) => item.id === ref.id) ? chat.dropped : [...chat.dropped, ref as never];
					chat.noteOnQuestion(question, refs.map((ref) => ({ id: ref.id, label: ref.label })));
				}}
				onremoveattached={(question, id) => chat.removeFromQuestion(question, id)}
			/>
		</div>
	{/if}
{/if}
