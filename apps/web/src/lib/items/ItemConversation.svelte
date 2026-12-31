<script lang="ts">
	/*
	 * An item's Conversation tab (step W10), on Pane's chat column: one stream of the agent's turns and the team's
	 * messages (`.p-msg`), handover lines between them, shared chat summaries as cards, the turn in progress, and the
	 * composer at the foot with "To the agent / To the team". Stateless: `ItemConversation` and `ComposerState` hold it.
	 */
	import type { ComponentProps, Snippet } from "svelte";
	import { plural } from "@yard/shared";
	import { Alert, Avatar, Button, EmptyState, Icon, Segmented, Skeleton, Spinner } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { referenceChipOf } from "#lib/chat/message-mentions.ts";
	import { clockTime, fileName } from "#lib/chat/feed.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import type { ComposerAttachment, ComposerObject, ComposerSuggestion } from "#lib/composer/types.ts";
	import type { Trigger } from "#lib/composer/triggers.ts";
	import type { PasteData } from "#lib/composer/paste.ts";
	import type { FileFinderGroup } from "@yard/shared/ui";
	import type { RunCardView } from "#lib/runs/run-card.ts";
	import type { Audience, StreamEntry } from "./conversation.svelte.ts";
	import ItemRunCard from "./ItemRunCard.svelte";
	import RefHover from "#lib/shell/chip/RefHover.svelte";


	interface Props {
		entries: StreamEntry[];
		status: "idle" | "loading" | "ready" | "error";
		error?: string | null;
		/** The turn the agent is on: what it said so far and its step. */
		live?: { text: string; step: string | null } | null;
		audience: Audience;
		/** The item has an agent chat: "To the agent" can be picked. */
		hasAgent: boolean;
		agentName?: string;
		me?: string | null;
		fileHref?: (path: string) => string | null;
		/** The item's project (workspace): the refs in the text show their hover previews, a mod entity's views read from it. */
		workspaceId?: string | null;
		/** Older entries over this many are folded under "n earlier". */
		fold?: number;
		onaudience: (to: Audience) => void;
		onretry?: () => void;
		/** The composer, as `composerProps(state)` gives it, and Send. */
		composer: {
			value: string;
			attachments: ComposerAttachment[];
			suggestions: ComposerSuggestion[];
			trigger: Trigger | null;
			caret: number | null;
			busy: boolean;
			ready: boolean;
			error: string | null;
			oninput: (value: string, caret: number | null) => void;
			onfiles: (files: File[]) => void;
			onpaste: (data: PasteData) => boolean;
			onremove: (id: string) => void;
			onpick: (s: ComposerSuggestion) => void;
			ondismiss: () => void;
		};
		onsend: () => void;
		files?: { query: string; groups: FileFinderGroup[]; loading?: boolean; onquery: (q: string) => void; onpick: (path: string) => void } | null;
		objects?: { query: string; items: ComposerObject[]; loading?: boolean; onquery: (q: string) => void; onpick: (obj: ComposerObject) => void } | null;
		/** The model picker in the composer: shown while the message goes to the agent. */
		model?: ComponentProps<typeof Composer>["model"];
		/** Over the stream: the storage box, plan summary, outputs. */
		head?: Snippet;
		phone?: boolean;
		/** An agent turn's run card: Approve diff (opens the Changes tab) and Request changes. */
		onapprovediff?: () => void;
		onrequestchanges?: () => void;
		/** A failed turn's run card: Follow up (puts what to do next in the composer). */
		onfollowup?: (card: RunCardView) => void;
	}

	let { entries, status, error = null, live = null, audience, hasAgent, agentName = "the agent", me = null, fileHref, workspaceId = null, fold = 30, onaudience, onretry, composer, onsend, files = null, objects = null, model = null, head, phone = false, onapprovediff, onrequestchanges = () => onaudience("agent"), onfollowup }: Props = $props();
	// The composer is always on (spec D5).
	const composerOff = false;

	let unfolded = $state(false); // ui-state: "n earlier" was opened
	let log = $state<HTMLElement | null>(null); // ui-state: the scrolled log, kept at its end as entries come

	const hidden = $derived(unfolded ? 0 : Math.max(0, entries.length - fold));
	const shown = $derived(entries.slice(hidden));
	const placeholder = $derived(audience === "agent" ? `Reply to ${agentName}, @ to bring in another agent` : "Write to the team, @ to mention, # to link an object");

	$effect(() => {
		void shown.length;
		void live?.text;
		if (log) log.scrollTop = log.scrollHeight;
	});

	const href = (path: string) => fileHref?.(path) ?? null;
	// A `[[kind:target]](label)` the composer wrote (a doc, a prototype, a file, a link) reads as its chip.
	const html = (text: string) => renderMarkdown(text, { referenceChip: (ref) => referenceChipOf(ref, { fileHref: href }) });
</script>

<section class="p-chat conv" class:phone data-item-conversation={status}>
	<div class="p-chat-log log" bind:this={log}>
		<RefHover {workspaceId}>
		{#if head}<div class="head">{@render head()}</div>{/if}
		{#if status === "loading" || status === "idle"}
			<div class="pad" aria-busy="true"><Skeleton width="40%" /><Skeleton height={48} /><Skeleton width="60%" /></div>
		{:else if status === "error"}
			<div class="pad">
				<Alert tone="danger" title="The conversation could not be read">
					{error}
					{#snippet action()}{#if onretry}<Button size="sm" onclick={onretry}>Try again</Button>{/if}{/snippet}
				</Alert>
			</div>
		{:else if entries.length === 0 && !live}
			<EmptyState title="Nothing said yet" icon="message-square">
				{hasAgent ? `Write to ${agentName} or the team below.` : "Write to the team below, or Start work to bring in an agent."}
			</EmptyState>
		{:else}
			{#if hidden > 0}
				<div class="fold"><Button variant="ghost" size="sm" icon="chevron-up" onclick={() => (unfolded = true)} data-conv-earlier>{hidden} earlier</Button></div>
			{/if}
			{#each shown as entry (entry.id)}
				{#if entry.kind === "handover"}
					<div class="hand p-c3" data-conv-handover><span class="rule"></span><Icon name="arrow-right-left" size={12} /><span>{entry.text}</span><span class="rule"></span></div>
				{:else if entry.kind === "summary"}
					<article class="summary" data-conv-summary>
						<div class="p-msg-meta"><Icon name="file-text" size={13} /><b>{entry.mine ? "Your" : `${entry.author.name}'s`} session summary</b><span class="p-c3">{clockTime(entry.at)}</span></div>
						<div class="p-msg-body">{@html html(entry.text)}</div>
					</article>
				{:else}
					{@const agent = entry.kind === "turn" && entry.role === "agent"}
					{@const name = agent ? agentName : (entry.author?.name ?? "Someone")}
					{@const mine = !agent && !!me && entry.author?.id === me}
					<article class="p-msg line" class:mine data-conv-entry={entry.kind} data-conv-agent={agent || undefined}>
						{#if agent}
							<span class="bot"><Icon name="bot" size={14} /></span>
						{:else}
							<Avatar name={name} size={24} />
						{/if}
						<div class="p-msg-body">
							<div class="p-msg-meta">
								<b>{name}</b>
								{#if entry.kind === "turn" && entry.role === "user"}<span class="p-c3">to {agentName}</span>{/if}
								{#if entry.kind === "message" && entry.agent}<span class="p-c3">{entry.agent}</span>{/if}
								<span class="p-c3">{clockTime(entry.at)}</span>
								{#if entry.kind === "turn" && entry.steps > 0}<span class="p-c3">· {plural(entry.steps, "step")}</span>{/if}
							</div>
							<div class="text">{@html html(entry.text)}</div>
							{#if entry.kind === "turn" && entry.card}
								{@const card = entry.card}
								<ItemRunCard {card} title={`${agentName}'s turn`} {onapprovediff} {onrequestchanges} onfollowup={onfollowup ? () => onfollowup(card) : undefined} />
							{/if}
							{#if entry.attachments.length}
								<div class="files">
									{#each entry.attachments as path (path)}
										{@const to = href(path)}
										{#if to}<a class="p-chip" href={to}><Icon name="paperclip" size={12} />{fileName(path)}</a>{:else}<span class="p-chip"><Icon name="paperclip" size={12} />{fileName(path)}</span>{/if}
									{/each}
								</div>
							{/if}
						</div>
					</article>
				{/if}
			{/each}
			{#if live}
				<article class="p-msg line" data-conv-live>
					<span class="bot"><Icon name="bot" size={14} /></span>
					<div class="p-msg-body">
						<div class="p-msg-meta"><b>{agentName}</b><span class="p-c3">working</span></div>
						{#if live.text}<div class="text">{@html html(live.text)}</div>{/if}
						<div class="p-livestep"><Spinner size="sm" /><span class="p-livestep-text">{live.step ?? "Thinking"}</span></div>
					</div>
				</article>
			{/if}
		{/if}
		</RefHover>
	</div>

	<!-- The project's Composer mod off (plan 05): the conversation is read only; agents still post. -->
	{#if composerOff}
	<div class="p-alert info foot" role="note" data-composer-off><Icon name="message-square" class="p-i" /><div>Composer is off in this project: the conversation can be read, not written to.</div></div>
	{:else}
	<Composer
		{...composer}
		{placeholder}
		{files}
		{objects}
		model={audience === "agent" ? model : null}
		compact={phone}
		label={audience === "agent" ? `Message to ${agentName}` : "Message to the team"}
		submitLabel={audience === "agent" ? "Send" : "Post"}
		onSubmit={onsend}
		class="foot"
	>
		{#snippet head()}
			<div class="to" data-conv-audience={audience}>
				<Segmented
					size="sm"
					role="radio"
					label="Who it goes to"
					value={audience}
					items={[
						{ value: "agent", label: "To the agent", icon: "bot", disabled: !hasAgent },
						{ value: "team", label: "To the team", icon: "users" },
					]}
					onchange={(v) => onaudience(v as Audience)}
				/>
				<span class="p-c3 hint">{audience === "agent" ? "Queues a turn on your account" : "People only: no turn"}</span>
			</div>
		{/snippet}
		{#snippet tools()}
			{#if phone}
				<!-- A phone takes a photo straight into the message. -->
				<label class="p-btn ghost sm photo" title="Add photo" data-conv-photo>
					<Icon name="image-plus" class="p-i" />
					<input type="file" accept="image/*" capture="environment" aria-label="Add photo" onchange={(e) => { const list = e.currentTarget.files; if (list?.length) composer.onfiles([...list]); e.currentTarget.value = ""; }} />
				</label>
			{/if}
		{/snippet}
	</Composer>
	{/if}
</section>

<style>
	.conv {
		flex: 1;
		min-height: 0;
	}
	.log {
		gap: var(--s1);
	}
	.head {
		padding: var(--s2) var(--s4) var(--s1);
	}
	.pad {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
	}
	.fold {
		display: flex;
		justify-content: center;
		padding: var(--s1);
	}
	.hand {
		display: flex;
		align-items: center;
		gap: var(--s1);
		padding: var(--s1) var(--s4);
		font-size: var(--text-sm);
	}
	.rule {
		flex: 1;
		height: 1px;
		background: var(--line);
	}
	.summary {
		margin: var(--s1) var(--s4);
		padding: var(--s2) var(--s3);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.bot {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		margin-top: 2px;
		border-radius: 50%;
		background: var(--accent-soft);
		color: var(--accent-text);
	}
	.text :global(p) {
		margin: 0 0 var(--s1);
	}
	.text :global(p:last-child) {
		margin: 0;
	}
	.files {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
		margin-top: var(--s1);
	}
	.to {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: 0 0 var(--s1);
	}
	.hint {
		font-size: var(--text-sm);
	}
	.conv :global(.foot) {
		margin: 0 var(--s3) var(--s3);
	}
	.phone .hint {
		display: none;
	}
	.photo {
		position: relative;
		min-width: 44px;
		min-height: 44px;
		justify-content: center;
	}
	.photo input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
	}
	.phone :global(.foot) {
		margin: 0 var(--s2) var(--s2);
	}
</style>
