<script lang="ts">
	/*
	 * An agent DM (plan W37): the workspace agent chat of before, in Chat. The head (History, New, Fork, Second
	 * opinion, Clear, Close), the messages with the reply as it comes, the agent's cards (its questions, an error with
	 * Retry), the queue and the background processes, and the composer with `/` commands, dictation, screen capture,
	 * the context meter and the ⌘↵ switch. Its system is the page's `AgentDmSystem`.
	 */
	import { tick } from "svelte";
	import { AttachmentCard, Avatar, Badge, Button, ChannelHead, DialogFooter, DialogHeader, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, TextArea } from "@yard/shared/ui";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import { turnImages } from "#lib/chat/turn-images.ts";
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
	}

	let { dm, onback }: Props = $props();

	let log = $state<HTMLElement | null>(null); // ui-state: the message log, to keep it at the bottom
	let historyAt = $state<HTMLElement | null>(null); // ui-state: the History menu's anchor
	let moreAt = $state<HTMLElement | null>(null); // ui-state: the ⋯ menu's anchor
	let picked = $state<Record<string, string>>({}); // ui-state: the options picked on the agent's question card, until sent

	const c = $derived(dm.controller);
	const messages = $derived(c?.messages ?? []);
	const live = $derived(c?.live ?? null);
	const queue = $derived(c?.queue ?? []);
	const background = $derived((c?.background ?? []).filter((b) => b.state === "running"));
	const questions = $derived(dm.questions);
	const context = $derived(c?.usage?.context && c.usage.context.window ? Math.min(100, Math.round((c.usage.context.tokens / c.usage.context.window) * 100)) : null);
	const placeholder = $derived(dm.modEnter ? "Message the agent · ⌘↵ to send · / for commands" : "Message the agent · / for commands");

	let atBottom = true;
	$effect(() => {
		void messages.length;
		void live?.text;
		if (!log || !atBottom) return;
		void tick().then(() => log && (log.scrollTop = log.scrollHeight));
	});
	const scrolled = () => log && (atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40);

	function answer() {
		const qs = questions;
		if (!qs.length || !c) return;
		void c.answer(qs, Object.fromEntries(qs.map((q) => [q.id, picked[q.id] ?? q.recommended ?? q.options?.[0] ?? ""])));
		picked = {};
	}
</script>

<section class="p-chat p-ld-main dm" aria-label={dm.title} data-agent-dm={dm.chatId}>
	<ChannelHead title={dm.title} kind="agent" description={dm.project ? `in ${dm.project.name}` : null} {onback}>
		{#snippet actions()}
			<button type="button" class="p-btn ghost sm" aria-haspopup="menu" onclick={(e) => ((historyAt = e.currentTarget), void dm.loadHistory())} data-agent-history><Icon name="history" size={14} /><span class="lbl">History</span></button>
			<button type="button" class="p-btn ghost sm" disabled={dm.busy === "new"} onclick={() => void dm.newChat()} data-agent-new><Icon name="plus" size={14} /><span class="lbl">New</span></button>
			<IconButton label="More" haspopup="menu" onclick={(e) => (moreAt = e.currentTarget as HTMLElement)}><Icon name="ellipsis" size={16} /></IconButton>
		{/snippet}
	</ChannelHead>

	<div class={["p-chat-log", !messages.length && !live && "top"]} bind:this={log} onscroll={scrolled} role="log" aria-live="polite" aria-label="Messages">
		{#if dm.error}
			<div class="p-alert danger note" role="alert">{dm.error}</div>
		{:else if !c || !c.loaded}
			<p class="p-c3 note">Loading…</p>
		{:else if !messages.length && !live}
			<div class="intro" data-chat-intro>
				<span class="intro-icon" aria-hidden="true"><Icon name="bot" size={20} /></span>
				<h2 class="intro-title">Ask the agent</h2>
				<p class="p-c2 intro-text">It runs in {dm.project?.name ?? "the project"} with the project's tools: it answers, and makes items, docs or runs when the work needs one. Type / for commands.</p>
			</div>
		{:else}
			{#if c.hasMore}<button type="button" class="p-btn ghost sm older" onclick={() => void c.loadOlder()}>Load older messages</button>{/if}
			{#each messages as m (m.id)}
				{#if m.role === "system"}
					<div class="p-daysep" role="separator">{m.text}</div>
				{:else}
					<div class="p-msg line" data-agent-message={m.role}>
						{#if m.role === "agent"}<span class="bot" aria-hidden="true"><Icon name="bot" size={16} /></span>{:else}<Avatar name={m.author?.name ?? "Me"} seed={m.author?.id} size={28} />{/if}
						<div class="p-msg-body">
							<div class="p-msg-meta">
								<b>{m.role === "agent" ? "Agent" : (m.author?.name ?? "Me")}</b>
								{#if m.role === "agent"}<Badge tone="accent" icon="bot">Agent</Badge>{/if}
								<span class="p-c3 p-num">{clockTime(m.createdAt)}</span>
							</div>
							<AgentReply text={m.text} fileSrc={dm.fileSrc} fileHref={dm.fileSrc} moreImages={m.role === "agent" ? turnImages(m.text, m.activity) : undefined} />
							{#each m.attachments as path (path)}
								<AttachmentCard name={path.split("/").at(-1) ?? path} kind={previewKind(path) === "image" ? "image" : previewKind(path) === "video" ? "video" : "file"} src={dm.fileSrc(path)} onopen={() => { const url = dm.fileSrc(path); if (url) window.open(url, "_blank", "noopener"); }} />
							{/each}
						</div>
					</div>
				{/if}
			{/each}
			{#if live && (live.text || live.activity.length)}
				<div class="p-msg line" data-agent-live>
					<span class="bot" aria-hidden="true"><Icon name="bot" size={16} /></span>
					<div class="p-msg-body">
						<div class="p-msg-meta"><b>Agent</b><span class="p-c3">{live.activity.findLast((a) => !a.parent)?.label ?? "Working…"}</span></div>
						{#if live.text}<AgentReply text={live.text} fileSrc={dm.fileSrc} fileHref={dm.fileSrc} streaming />{/if}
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

	<div class="send">
		<Composer {...composerProps(dm.composer)} {placeholder} label="Message the agent" sources={["upload", "link"]} objects={composerLinks(dm.composer).props} model={composerModel().props} sendOn={dm.modEnter ? "mod-enter" : "enter"} busy={dm.composer.sending || dm.compaction.running} onSubmit={() => void dm.send().then((ok) => ok && (atBottom = true))}>
			{#snippet tools()}
				{#if dm.dictation.supported}<IconButton label={dm.dictation.listening ? "Stop dictation" : "Dictate"} active={dm.dictation.listening} onclick={() => dm.dictate()}><Icon name="mic" size={16} /></IconButton>{/if}
				{#if dm.canCapture}<IconButton label="Attach a screenshot" onclick={() => void dm.capture()}><Icon name="monitor" size={16} /></IconButton>{/if}
				{#if context !== null}<span class={["p-c3 meter", context >= 80 && "full"]} title="Context used: {context}%. /compact summarizes and continues in a new chat." data-agent-context><span class="ring" style="--pct: {context}%" aria-hidden="true"></span>{context}%</span>{/if}
			{/snippet}
			{#snippet actions()}
				{#if c?.running}<Button variant="ghost" size="sm" disabled={c.stopping} onclick={() => void c.stop()}>Stop</Button>{/if}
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
		<MenuItem icon="git-fork" onselect={() => void dm.fork()}>Fork into a new DM</MenuItem>
		<MenuItem icon="bot" onselect={() => (dm.opinion = "")}>Second opinion…</MenuItem>
		<MenuItem icon="keyboard" onselect={() => dm.setModEnter(!dm.modEnter)}>{dm.modEnter ? "Send with Enter" : "Send with ⌘↵"}</MenuItem>
		<MenuDivider />
		<MenuItem icon="rotate-ccw" onselect={() => void dm.clear()}>Clear conversation</MenuItem>
		<MenuItem icon="x" tone="danger" onselect={() => void dm.close()}>Close DM</MenuItem>
	</Menu>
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
	.note {
		margin: auto 16px 8px;
	}
	.intro {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 16px 20px 12px;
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
