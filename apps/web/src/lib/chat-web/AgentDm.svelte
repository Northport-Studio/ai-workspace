<script lang="ts">
	/*
	 * An agent DM (plan W37): the workspace agent chat of before, in Chat. The head (History, New, Fork, Second
	 * opinion, Clear, Close), the messages with the reply as it comes, the agent's cards (its questions, an error with
	 * Retry), the queue and the background processes, and the composer with `/` commands, dictation, screen capture,
	 * the context meter and the ⌘↵ switch. Its system is the page's `AgentDmSystem`.
	 */
	import { tick, type Snippet } from "svelte";
	import { AgentMark, agentMarkFor, agentName, AttachmentCard, Avatar, Badge, Button, ChannelHead, DialogFooter, DialogHeader, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, platformKeys, Spinner, TextArea, TextField } from "@yard/shared/ui";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import AttachedCard from "#lib/chat/AttachedCard.svelte";
	import { ATTACHED } from "#lib/chat/attached.svelte.ts";
	import { cardsLast } from "#lib/chat/stage.ts";
	import { replyChips } from "#lib/chat/message-mentions.ts";
	import { turnImages } from "#lib/chat/turn-images.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { previewKind } from "#lib/files/preview-kind.ts";
	import { clockTime } from "#lib/chat/feed.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import { composerLinks, composerModel } from "#lib/composer/sources.svelte.ts";
	import type { AgentDmSystem } from "./agent-dm.svelte.ts";

	interface Props {
		dm: AgentDmSystem;
		/** The phone: back to the list. */
		onback?: () => void;
		/** In the right panel (Ask): a narrow head, the avatars small, no chat needed before the first message. */
		panel?: boolean;
		/** Inside another thing's page (an automation's): no head of its own, and no card for that thing. */
		within?: string | null;
		/** What the empty chat says under its title. */
		intro?: string;
		/** More buttons of the head. */
		actions?: Snippet;
		/** Just above the composer: what the next message is about. */
		above?: Snippet;
	}

	let { dm, onback, panel = false, within = null, intro, actions: more, above }: Props = $props();

	let log = $state<HTMLElement | null>(null); // ui-state: the message log, to keep it at the bottom
	let historyAt = $state<HTMLElement | null>(null); // ui-state: the History menu's anchor
	let moreAt = $state<HTMLElement | null>(null); // ui-state: the ⋯ menu's anchor
	let picked = $state<Record<string, string>>({}); // ui-state: the options picked on the agent's question card, until sent

	const shell = getShellState();
	/** References (`[[item:SHED-4]](Title)`) as chips that open, in this chat's project. */
	const chips = $derived(replyChips(shell?.slug ? { org: shell.slug, scope: dm.project?.key ?? "all" } : null));
	const c = $derived(dm.controller);
	const messages = $derived(c?.messages ?? []);
	const live = $derived(c?.live ?? null);
	/** Who the running turn is: the agent picked for this chat. */
	const answering = $derived(messages.findLast((m) => m.agent)?.agent?.provider ?? dm.choice?.agent ?? null);
	/** A person's line breaks stay: Markdown would join the lines. */
	const textOf = (m: { role: string; text: string }) => (m.role === "user" ? m.text.replace(/(?<!\n)\n(?!\n)/g, "  \n") : m.text);
	const queue = $derived(c?.queue ?? []);
	const background = $derived((c?.background ?? []).filter((b) => b.state === "running"));
	const questions = $derived(dm.questions);
	const attached = $derived(dm.attached.filter((a) => a.objectId !== within));
	const context = $derived(c?.usage?.context && c.usage.context.window ? Math.min(100, Math.round((c.usage.context.tokens / c.usage.context.window) * 100)) : null);
	const placeholder = $derived(dm.modEnter ? `Message the agent · ${platformKeys("⌘↵")} to send · / for commands` : "Message the agent · / for commands");

	let atBottom = true;
	$effect(() => {
		void messages.length;
		void live?.text;
		if (!log || !atBottom) return;
		void tick().then(() => log && (log.scrollTop = log.scrollHeight));
	});
	const scrolled = () => log && (atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40);

	const send = () => void dm.send().then((ok) => ok && (atBottom = true));

	function answer() {
		const qs = questions;
		if (!qs.length || !c) return;
		void c.answer(qs, Object.fromEntries(qs.map((q) => [q.id, picked[q.id] ?? q.recommended ?? q.options?.[0] ?? ""])));
		picked = {};
	}
</script>

{#snippet mark(provider: string | null)}
	{#if provider}<span class="who" aria-hidden="true"><AgentMark {...agentMarkFor(provider)} /></span>{:else}<span class="bot" aria-hidden="true"><Icon name="bot" size={16} /></span>{/if}
{/snippet}

<section class={["p-chat p-ld-main dm", { panel }]} aria-label={dm.title} data-agent-dm={dm.chatId}>
	{#if !within}
	<ChannelHead title={dm.title} kind="agent" description={dm.project ? `in ${dm.project.name}` : null} {onback}>
		{#snippet actions()}
			<button type="button" class="p-btn ghost sm" aria-haspopup="menu" onclick={(e) => ((historyAt = e.currentTarget), void dm.loadHistory())} data-agent-history><Icon name="history" size={14} /><span class="lbl">History</span></button>
			<button type="button" class="p-btn ghost sm" disabled={dm.busy === "new"} onclick={() => void dm.newChat()} data-agent-new><Icon name="plus" size={14} /><span class="lbl">New</span></button>
			<IconButton label="More" haspopup="menu" disabled={!dm.chatId} onclick={(e) => (moreAt = e.currentTarget as HTMLElement)}><Icon name="ellipsis" size={16} /></IconButton>
			{@render more?.()}
		{/snippet}
	</ChannelHead>
	{/if}
	{#if attached.length}
		<div class="attached" aria-label="What this chat works on" data-chat-attached>
			<span class="p-c3 p-sm">Chat of</span>
			{#each attached as a (a.objectId)}
				{@const v = dm.things.view(a)}
				<span class="p-chip" data-type={ATTACHED[a.kind].chip}>
					<a class="to" href={v.href}><Icon name={ATTACHED[a.kind].icon} size={12} /><span class="p-ell">{a.key ?? v.title}</span></a>
					<button type="button" class="off" aria-label="Take the chat off {a.key ?? v.title}" title="Take the chat off it" disabled={dm.busy === "attach"} onclick={() => void dm.detach(a)}><Icon name="x" size={12} /></button>
				</span>
			{/each}
		</div>
	{/if}

	<div class={["p-chat-log", !messages.length && !live && "top"]} bind:this={log} onscroll={scrolled} role="log" aria-live="polite" aria-label="Messages">
		{#if dm.error}
			<div class="p-alert danger note" role="alert">{dm.error}</div>
		{:else if dm.chatId && !c?.loaded}
			<p class="p-c3 note">Loading…</p>
		{:else if !messages.length && !live && !dm.stage}
			<div class="intro" data-chat-intro>
				<span class="intro-icon" aria-hidden="true"><Icon name="bot" size={20} /></span>
				<h2 class="intro-title">Ask the agent</h2>
				<p class="p-c2 intro-text">{#if intro}{intro}{:else}It runs in {dm.project?.name ?? "the project"} with the project's tools: it answers, and makes items, docs or runs when the work needs one. Type / for commands.{/if}</p>
			</div>
		{:else}
			{#if c?.hasMore}<button type="button" class="p-btn ghost sm older" onclick={() => void c.loadOlder()}>Load older messages</button>{/if}
			{#each cardsLast(messages) as m (m.id)}
				{#if m.attached}
					{#if m.attached.objectId !== within}<div class="made"><AttachedCard attachment={m.attached} verb={m.attached.verb} things={dm.things} /></div>{/if}
				{:else if m.role === "system"}
					<div class="p-daysep" role="separator">{m.text}</div>
				{:else}
					<div class="p-msg line" data-agent-message={m.role}>
						{#if m.role === "agent"}{@render mark(m.agent?.provider ?? null)}{:else}<Avatar name={m.author?.name ?? "Me"} seed={m.author?.id} size={28} />{/if}
						<div class="p-msg-body">
							<div class="p-msg-meta">
								<b>{m.role === "agent" ? (m.agent ? agentName(m.agent.provider) : "Agent") : (m.author?.name ?? "Me")}</b>
								{#if m.role === "agent" && m.agent}<Badge tone="accent" icon="bot">Agent</Badge>{/if}
								<span class="p-c3 p-num">{clockTime(m.createdAt)}</span>
							</div>
							<AgentReply {...chips} text={textOf(m)} fileSrc={dm.fileSrc} fileHref={dm.fileSrc} moreImages={m.role === "agent" ? turnImages(m.text, m.activity) : undefined} />
							{#each m.attachments as path (path)}
								<AttachmentCard name={path.split("/").at(-1) ?? path} kind={previewKind(path) === "image" ? "image" : previewKind(path) === "video" ? "video" : "file"} src={dm.fileSrc(path)} onopen={() => { const url = dm.fileSrc(path); if (url) window.open(url, "_blank", "noopener"); }} />
							{/each}
						</div>
					</div>
				{/if}
			{/each}
			{#if dm.stage}
				<div class="p-msg line" data-agent-live>
					{@render mark(answering)}
					<div class="p-msg-body">
						<div class="p-msg-meta"><b>{answering ? agentName(answering) : "Agent"}</b></div>
						{#if live?.text}<AgentReply {...chips} text={live.text} fileSrc={dm.fileSrc} fileHref={dm.fileSrc} streaming />{/if}
						<div class="p-livestep" role="status" data-agent-stage><Spinner size="sm" /><span class="p-livestep-text">{dm.stage}</span></div>
					</div>
				</div>
			{/if}
		{/if}

		{#if questions.length && c}
			<div class="p-card card" data-agent-card="questions">
				{#each questions as q (q.id)}
					<p class="q"><b>{q.question}</b></p>
					{#if q.options?.length}
						<div class="opts" role="radiogroup" aria-label={q.question}>
							{#each q.options as o (o)}
								<button type="button" role="radio" aria-checked={(picked[q.id] ?? q.recommended) === o} class={["p-btn sm", (picked[q.id] ?? q.recommended) === o ? "primary" : "ghost"]} onclick={() => (picked = { ...picked, [q.id]: o })}>{o}{#if q.recommended === o}<span class="p-c3"> · Recommended</span>{/if}</button>
							{/each}
						</div>
					{/if}
				{/each}
				<div class="row"><Button variant="primary" size="sm" disabled={c.answering} onclick={answer}>Send answers</Button><Button variant="ghost" size="sm" onclick={() => c.decideForMe(questions)}>Decide for me</Button></div>
			</div>
		{/if}
		{#if c?.problem}
			<div class="p-alert danger card" role="alert" data-agent-card="problem">
				<span>{c.problem.message}</span>
				<span class="grow"></span>
				<Button variant="ghost" size="sm" disabled={c.retrying} onclick={() => void c.retry()}>Retry</Button>
				<IconButton label="Dismiss" onclick={() => c.dismissProblem()}><Icon name="x" size={14} /></IconButton>
			</div>
		{/if}
	</div>

	{#if queue.length || background.length}
		<div class="queue" aria-label="Queued and in the background" data-agent-queue>
			{#each queue as q (q.id)}
				<div class="qrow">
					<Icon name="clock" size={14} />
					<span class="qtext" title={q.text}>{q.text || "A message"}</span>
					{#if q.held}<span class="p-c3">waiting for usage</span>{/if}
					{#if q.steerable && live?.canSteer}<button type="button" class="p-btn ghost sm" disabled={q.steering} onclick={() => void c?.steer(q.id)}>Send now</button>{/if}
					<IconButton label="Take back" onclick={() => void c?.unqueue(q.id)}><Icon name="x" size={14} /></IconButton>
				</div>
			{/each}
			{#each background as b (b.id)}
				<div class="qrow" data-agent-background={b.id}>
					<Icon name="terminal" size={14} />
					<span class="qtext p-mono" title={b.command}>{b.command}</span>
					<span class="p-c3">in the background</span>
					<button type="button" class="p-btn ghost sm" disabled={c?.stoppingBackground.includes(b.id)} onclick={() => void c?.stopBackground(b.id)}>Stop</button>
				</div>
			{/each}
			{#if queue.length > 1}<button type="button" class="p-btn ghost sm clearq" onclick={() => void c?.clearQueue()}>Clear queue</button>{/if}
		</div>
	{/if}

	{@render above?.()}
	<div class="send">
		<Composer {...composerProps(dm.composer)} {placeholder} label="Message the agent" sources={["upload", "link"]} objects={composerLinks(dm.composer).props} model={composerModel().propsOf(dm.choice, (to) => dm.pick(to))} sendOn={dm.modEnter ? "mod-enter" : "enter"} busy={dm.composer.sending || dm.compaction.running} onSubmit={send}>
			{#snippet tools()}
				{#if dm.dictation.supported}<IconButton label={dm.dictation.listening ? "Stop dictation" : "Dictate"} active={dm.dictation.listening} onclick={() => dm.dictate()}><Icon name="mic" size={16} /></IconButton>{/if}
				{#if dm.canCapture}<IconButton label="Attach a screenshot" onclick={() => void dm.capture()}><Icon name="monitor" size={16} /></IconButton>{/if}
				{#if context !== null}<span class={["p-c3 meter", context >= 80 && "full"]} title="Context used: {context}%. /compact summarizes and continues in a new chat." data-agent-context><span class="ring" style="--pct: {context}%" aria-hidden="true"></span>{context}%</span>{/if}
			{/snippet}
			{#snippet actions()}
				{#if c?.running}<Button variant="ghost" size="sm" disabled={c.stopping} onclick={() => void c.stop()}>Stop</Button>{/if}
				<!-- While the agent works, a message waits in the queue for its turn. -->
				<Button variant="primary" size="sm" icon="arrow-up" loading={dm.composer.sending} disabled={!dm.composer.canSend || dm.compaction.running} onclick={send} data-composer-send>{c?.running ? "Queue" : "Send"}</Button>
			{/snippet}
		</Composer>
	</div>
</section>

{#if historyAt}
	<Menu anchor={historyAt} placement="bottom-end" width={320} label="History" onclose={() => (historyAt = null)}>
		{#each dm.history as h (h.id)}
			<MenuItem icon={h.working ? "loader" : "message-square"} onselect={() => dm.deps.goto(dm.deps.href(h.id))}>{h.title}<span class="p-c3 hmeta">{h.detail}</span></MenuItem>
		{:else}
			<MenuItem icon="message-square" disabled onselect={() => {}}>No other agent DMs yet</MenuItem>
		{/each}
	</Menu>
{/if}

{#if moreAt}
	<Menu anchor={moreAt} placement="bottom-end" width={240} label="Agent DM menu" onclose={() => (moreAt = null)}>
		<MenuItem icon="circle-dot" disabled={!messages.length} onselect={() => void dm.toTask()}>Make a task from this chat</MenuItem>
		<MenuItem icon="link" onselect={() => (dm.attaching = "")}>Make it the chat of a task…</MenuItem>
		<MenuDivider />
		<MenuItem icon="git-fork" onselect={() => void dm.fork()}>Fork into a new DM</MenuItem>
		<MenuItem icon="bot" onselect={() => (dm.opinion = "")}>Second opinion…</MenuItem>
		<MenuItem icon="keyboard" onselect={() => dm.setModEnter(!dm.modEnter)}>{dm.modEnter ? "Send with Enter" : platformKeys("Send with ⌘↵")}</MenuItem>
		<MenuDivider />
		<MenuItem icon="rotate-ccw" onselect={() => void dm.clear()}>Clear conversation</MenuItem>
		<MenuItem icon="x" tone="danger" onselect={() => void dm.close()}>Close DM</MenuItem>
	</Menu>
{/if}

{#if dm.attaching !== null}
	<Modal label="Make it the chat of a task" width={420} onclose={() => (dm.attaching = null)}>
		<DialogHeader title="Make it the chat of a task" />
		<p class="p-c2">The task shows this chat, and its agent keeps working from what was said here.</p>
		<TextField label="Task" placeholder="{dm.project?.key ?? 'SHED'}-12" value={dm.attaching} autofocus oninput={(v: string) => (dm.attaching = v)} onenter={() => void dm.attachTo()} />
		<DialogFooter>
			<Button variant="ghost" onclick={() => (dm.attaching = null)}>Cancel</Button>
			<Button variant="primary" disabled={!dm.attaching.trim()} loading={dm.busy === "attach"} onclick={() => void dm.attachTo()} data-chat-attach-confirm>Attach</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if dm.opinion !== null}
	<Modal label="Second opinion" width={480} onclose={() => (dm.opinion = null)}>
		<DialogHeader title="Ask another agent" />
		<p class="p-c2">It reads this conversation and answers here, beside this agent's reply.</p>
		<TextArea label="Question" value={dm.opinion} oninput={(v: string) => (dm.opinion = v)} rows={3} />
		<DialogFooter>
			<Button variant="ghost" onclick={() => (dm.opinion = null)}>Cancel</Button>
			<Button variant="primary" disabled={!dm.opinion.trim() || dm.busy === "opinion"} onclick={() => void dm.secondOpinion()}>Ask</Button>
		</DialogFooter>
	</Modal>
{/if}

<style>
	.dm {
		flex: 1;
		min-width: 0;
		height: 100%;
	}
	/* In the right panel: its column is narrow, so the head and the margins are. */
	.panel .send {
		padding: 0 8px 8px;
	}
	.panel :global(.p-composer) {
		margin: 0;
	}
	.note {
		margin: auto 16px 8px;
	}
	.intro {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 16px 20px 12px;
	}
	.attached {
		display: flex;
		flex: none;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding: 6px 16px;
		border-bottom: 1px solid var(--line);
	}
	.attached .to {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		max-width: 220px;
		color: inherit;
		text-decoration: none;
	}
	.attached .off {
		display: inline-grid;
		place-items: center;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-3);
		cursor: pointer;
	}
	/* In line with what was said, past the faces. */
	.made {
		padding: 6px 16px 6px 52px;
	}
	.dm.panel .made {
		padding-left: 16px;
	}
	.intro-icon,
	.bot {
		display: grid;
		place-items: center;
		flex: none;
		border-radius: var(--r-3);
		background: var(--sunken);
		color: var(--text-2);
	}
	.who {
		display: grid;
		place-items: start center;
		flex: none;
		width: 28px;
	}
	.intro-icon {
		width: 40px;
		height: 40px;
		margin-bottom: 6px;
	}
	.bot {
		width: 28px;
		height: 28px;
	}
	.intro-title {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 650;
	}
	.intro-text {
		margin: 0;
		max-width: 60ch;
	}
	.older {
		align-self: center;
		margin-bottom: 6px;
	}
	.card {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 6px 16px;
		padding: 10px 12px;
	}
	.card .q {
		flex-basis: 100%;
		margin: 0;
	}
	.opts,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		flex-basis: 100%;
	}
	.grow {
		flex: 1;
	}
	.queue {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 0 12px 6px;
		padding: 4px 8px;
		border-radius: var(--r-3);
		background: var(--sunken);
	}
	.qrow {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 32px;
		color: var(--text-2);
	}
	.qtext {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text);
	}
	.clearq {
		align-self: flex-end;
	}
	.send {
		flex: none;
		padding: 0 12px 12px;
	}
	.meter {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-left: 4px;
	}
	.ring {
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: conic-gradient(var(--accent) var(--pct), var(--line) 0);
	}
	.meter.full .ring {
		background: conic-gradient(var(--danger) var(--pct), var(--line) 0);
	}
	.hmeta {
		display: block;
		font-size: var(--text-sm);
	}
	/* A narrow chat (a phone, or a narrow window): History and New keep only their icons. */
	@container p-ld-pane (max-width: 479px) {
		.lbl {
			display: none;
		}
	}
	/* The phone: 44px tap targets. */
	:global(.p-phone) .dm :global(.p-ib),
	:global(.p-phone) .dm :global(.p-btn) {
		min-height: 44px;
		min-width: 44px;
	}
	:global(.p-phone) .send {
		padding: 0 8px calc(8px + env(safe-area-inset-bottom));
	}
</style>
