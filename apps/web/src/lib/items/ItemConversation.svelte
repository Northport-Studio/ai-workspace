<script lang="ts">
	/*
	 * An item's Conversation tab (step W10), on Pane's chat column: one stream of the agent's turns and the team's
	 * messages (`.p-msg`), handover lines between them, shared chat summaries as cards, the turn in progress, and the
	 * composer at the foot with "To the agent / To the team". Stateless: `ItemConversation` and `ComposerState` hold it.
	 */
	import { tick, untrack, type ComponentProps, type Snippet } from "svelte";
	import { plural } from "@yard/shared";
	import { goto } from "$app/navigation";
	import { AgentMark, agentMarkFor, agentName as nameOfAgent, Alert, AttachmentCard, Avatar, Button, EmptyState, Icon, Menu, MenuDivider, MenuItem, Segmented, Skeleton, Spinner } from "@yard/shared/ui";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import AttachedCard from "#lib/chat/AttachedCard.svelte";
	import type { AttachedThings } from "#lib/chat/attached.svelte.ts";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { attachmentKind } from "#lib/chat-web/message-stream.svelte.ts";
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
	import type { StepFolder } from "./step-path.ts";
	import RefHover from "#lib/shell/chip/RefHover.svelte";
	import { objectReferenceChip, objectReferenceHref, type ObjectChipPlace, type ObjectReference } from "#lib/chat/object-references.ts";
	import { modelFormat } from "#lib/model/model-file.ts";
	import ModelPreview from "#lib/model/ModelPreview.svelte";
	import type { ExampleEmbedSource } from "#lib/research/examples/example-embeds.svelte.ts";


	interface Props {
		entries: StreamEntry[];
		status: "idle" | "loading" | "ready" | "error";
		error?: string | null;
		/** The turn the agent is on: what it said so far and its step. */
		live?: { text: string; step: string | null; card?: RunCardView | null } | null;
		audience: Audience;
		/** The item has an agent chat: "To the agent" can be picked. */
		hasAgent: boolean;
		agentName?: string;
		/** The agent a message goes to (`claude`), for its mark while it works. */
		provider?: string | null;
		/** The item's folder: the run cards name files from there. */
		folder?: StepFolder | null;
		/** This item: a chat's line that it was attached here is no card. */
		itemId?: string | null;
		/** The cards of what its chats made (`AttachedThings`); without it, their lines only. */
		things?: AttachedThings | null;
		me?: string | null;
		fileHref?: (path: string) => string | null;
		/** Where a code span or a link in the text leads, when it names a file that exists; default: as `fileHref`. */
		textHref?: (text: string) => string | null;
		/** Where a path in a message loads from: pictures, videos and attachments draw inline, as in Chat. */
		fileSrc?: (path: string) => string | null;
		/** The item's project (workspace): the refs in the text show their hover previews, a mod entity's views read from it. */
		workspaceId?: string | null;
		/** Where `#` references lead (the org and project): runs, files, docs and examples read as chips. */
		place?: ObjectChipPlace | null;
		/** Research examples a message links to open here, in a card (`ExampleEmbeds`, from the page). */
		examples?: ExampleEmbedSource | null;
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
		/** Over the stream, scrolling with it: the item's description. */
		head?: Snippet;
		/** What the item asks for now, floating over the end of the log; the log keeps its height free. */
		bar?: Snippet;
		/** The item has no agent yet: a message to the agent starts the work. */
		starts?: boolean;
		/** The id of the message the address points at. */
		landing?: string | null;
		/** Right-click on a message: Copy text and Copy link. */
		oncopytext?: (text: string) => void;
		oncopylink?: (id: string) => void;
		phone?: boolean;
		/** An agent turn's run card: Approve diff (opens the Changes tab) and Request changes. */
		onapprovediff?: () => void;
		onrequestchanges?: () => void;
		/** A failed turn's run card: Follow up (puts what to do next in the composer). */
		onfollowup?: (card: RunCardView) => void;
	}

	let { entries, status, error = null, live = null, audience, hasAgent, agentName = "the agent", provider = null, folder = null, itemId = null, things = null, me = null, fileHref, textHref, fileSrc, workspaceId = null, place = null, examples = null, fold = 30, onaudience, onretry, composer, onsend, files = null, objects = null, model = null, head, bar, starts = false, landing = null, oncopytext, oncopylink, phone = false, onapprovediff, onrequestchanges = () => onaudience("agent"), onfollowup }: Props = $props();
	let unfolded = $state(false); // ui-state: "n earlier" was opened
	let log = $state<HTMLElement | null>(null); // ui-state: the scrolled log
	let body = $state<HTMLElement | null>(null); // ui-state: what is in the log, its height followed
	let atEnd = $state(true); // ui-state: the log is read at its end, so it stays there as entries come
	let barHeight = $state(0); // ui-state: the floating bar's height, kept free under the last message
	let menu = $state<{ entry: StreamEntry; anchor: HTMLElement; point: MenuPoint | null } | null>(null); // ui-state: the message whose right-click menu is open

	/** The first entry shown while older ones are folded: it stays the first as new ones come, so nothing shifts. */
	let cut: string | null = null; // ui-state
	const hidden = $derived.by(() => {
		if (unfolded) return 0;
		const at = cut ? entries.findIndex((e) => e.id === cut) : -1;
		if (at >= 0 && entries.length - at >= Math.min(fold, entries.length)) return at;
		const from = Math.max(0, entries.length - fold);
		cut = entries[from]?.id ?? null;
		return from;
	});
	const shown = $derived(entries.slice(hidden));
	const placeholder = $derived(audience === "agent" ? (starts ? `Say what to do; ${agentName} starts on it` : `Reply to ${agentName}, @ to bring in another agent`) : "Write to the team, @ to mention, # to link an object");

	const toEnd = () => log && (log.scrollTop = log.scrollHeight);
	/** It follows the talk only while it is read at its end: scrolled up, what is read stays where it is. */
	$effect(() => {
		if (!log || !body) return;
		const follow = new ResizeObserver(() => atEnd && toEnd());
		follow.observe(log);
		follow.observe(body);
		return () => follow.disconnect();
	});
	$effect(() => {
		void barHeight;
		if (untrack(() => atEnd)) toEnd();
	});
	function scrolled() {
		if (log) atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
	}
	function jump() {
		atEnd = true;
		toEnd();
	}

	// A message's link (`#m-<id>`): it opens the conversation at that message, once it is there.
	let landed = ""; // ui-state: the link already followed
	$effect(() => {
		const id = landing;
		if (!id || id === landed || status !== "ready" || !entries.some((e) => e.id === id)) return;
		landed = id;
		untrack(() => {
			if (!shown.some((e) => e.id === id)) unfolded = true;
			atEnd = false;
		});
		void tick().then(() => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "center" }));
	});

	function context(event: MouseEvent, entry: StreamEntry) {
		// A link has its own menu, a picture the browser's.
		if ((event.target as Element).closest("a, img, video")) return;
		const at = contextMenuAt(event);
		if (at) menu = { entry, anchor: event.currentTarget as HTMLElement, point: at.point ?? null };
	}
	const menuCard = $derived(menu?.entry.kind === "turn" ? menu.entry.card : null);
	function choose(act: () => void) {
		menu = null;
		act();
	}

	function send() {
		jump();
		onsend();
	}

	const href = (path: string) => fileHref?.(path) ?? null;
	const named = (text: string) => (textHref ?? fileHref)?.(text) ?? null;
	// A `[[kind:target]](label)` the composer wrote (a doc, a prototype, a file, a link) reads as its chip.
	const referenceChip = (ref: Parameters<typeof referenceChipOf>[0]) => referenceChipOf(ref, { fileHref: href, place: place ?? undefined });
	// `[[run:…]]`, `[[example:…]]`, `[[file:…]]` and the other objects `#` links, as chips with hover previews.
	const objectChip = (ref: ObjectReference) => (place ? objectReferenceChip(ref, { ...place, fileHref: href }) : null);
	const exampleHref = (id: string) => (place?.scope ? objectReferenceHref("example", id, place) : null);
	const html = (text: string) => renderMarkdown(text, { referenceChip, objectChip, workspaceUrl: fileSrc });
	const src = (path: string) => fileSrc?.(path) ?? null;
</script>

<!-- The same mark as on the turn's card. -->
{#snippet mark(by: string | null)}
	{#if by}<span class="mark"><AgentMark {...agentMarkFor(by)} size="md" /></span>{:else}<span class="bot"><Icon name="bot" size={14} /></span>{/if}
{/snippet}

<section class="p-chat conv" class:phone data-item-conversation={status}>
	<div class="view">
	<div class="p-chat-log log" bind:this={log} onscroll={scrolled} style:padding-bottom={barHeight ? `${barHeight}px` : undefined} data-conv-log>
		<div class="column" bind:this={body}>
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
		{:else if entries.length === 0 && !live && starts}
			<!-- The composer says what to write: a box saying nothing was said would only repeat it. -->
		{:else if entries.length === 0 && !live}
			<EmptyState title="No messages yet" icon="message-square">
				{hasAgent ? `No agent is working on this now. Write to ${agentName} or the team below.` : "No agent works on this yet. Start one above, or write to the team below."}
			</EmptyState>
		{:else}
			{#if hidden > 0}
				<div class="fold"><Button variant="ghost" size="sm" icon="chevron-up" onclick={() => (unfolded = true)} data-conv-earlier>{hidden} earlier</Button></div>
			{/if}
			{#each shown as entry (entry.id)}
				{#if entry.kind === "handover" && entry.attached && things && entry.attached.id !== itemId}
					<AttachedCard attachment={entry.attached} verb={entry.attached.verb} {things} />
				{:else if entry.kind === "handover"}
					<div class="hand p-c3" data-conv-handover><span class="rule"></span><Icon name="arrow-right-left" size={12} /><span>{entry.text}</span><span class="rule"></span></div>
				{:else if entry.kind === "summary"}
					<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
					<article class="summary" id={`m-${entry.id}`} class:landed={landing === entry.id} oncontextmenu={(e) => context(e, entry)} data-conv-summary>
						<div class="p-msg-meta"><Icon name="file-text" size={13} /><b>{entry.mine ? "Your" : `${entry.author.name}'s`} session summary</b><span class="p-c3">{clockTime(entry.at)}</span></div>
						<div class="p-msg-body">{@html html(entry.text)}</div>
					</article>
				{:else}
					{@const agent = entry.kind === "turn" && entry.role === "agent"}
					{@const by = entry.kind === "turn" && entry.provider ? nameOfAgent(entry.provider) : agentName}
					{@const name = agent ? by : (entry.author?.name ?? "Someone")}
					{@const mine = !agent && !!me && entry.author?.id === me}
					<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
					<article class="p-msg line" class:mine class:landed={landing === entry.id} id={`m-${entry.id}`} oncontextmenu={(e) => context(e, entry)} data-conv-entry={entry.kind} data-conv-agent={agent || undefined}>
						{#if agent}
							{@render mark(entry.kind === "turn" ? (entry.provider ?? null) : null)}
						{:else}
							<Avatar name={name} size={24} />
						{/if}
						<div class="p-msg-body">
							<div class="p-msg-meta">
								<b>{name}</b>
								{#if entry.kind === "turn" && entry.role === "user"}<span class="p-c3">to {by}</span>{/if}
								{#if entry.kind === "message" && entry.agent}<span class="p-c3">{entry.agent}</span>{/if}
								<span class="p-c3">{clockTime(entry.at)}</span>
								{#if entry.kind === "turn" && entry.steps > 0}<span class="p-c3">· {plural(entry.steps, "step")}</span>{/if}
							</div>
							<!-- As Chat draws a reply: pictures, ```view cards, references as chips. -->
							{#if entry.text || (entry.kind === "turn" && entry.images?.length)}<div class="text"><AgentReply text={entry.text} moreImages={entry.kind === "turn" ? entry.images : undefined} fileHref={named} fileSrc={src} {referenceChip} {objectChip} {examples} {exampleHref} version={entry.id} /></div>{/if}
							{#if entry.kind === "turn" && entry.card}
								{@const card = entry.card}
								<ItemRunCard {card} {folder} title={`${by}'s turn`} {onapprovediff} {onrequestchanges} onfollowup={onfollowup ? () => onfollowup(card) : undefined} />
							{/if}
							{#if entry.attachments.length}
								<div class="files">
									{#each entry.attachments as path (path)}
										{@const to = href(path)}
										{@const bytes = src(path)}
										{@const model = bytes ? modelFormat(path) : null}
										{#if bytes && model}<ModelPreview src={bytes} format={model} name={fileName(path)} href={to} />
										{:else if bytes}<AttachmentCard name={fileName(path)} kind={attachmentKind(path)} src={bytes} onopen={to ? () => void goto(to) : undefined} />
										{:else if to}<a class="p-chip" href={to}><Icon name="paperclip" size={12} />{fileName(path)}</a>{:else}<span class="p-chip"><Icon name="paperclip" size={12} />{fileName(path)}</span>{/if}
									{/each}
								</div>
							{/if}
						</div>
					</article>
				{/if}
			{/each}
			{#if live}
				<article class="p-msg line" data-conv-live>
					{@render mark(provider)}
					<div class="p-msg-body">
						<div class="p-msg-meta"><b>{agentName}</b><span class="p-c3">working</span></div>
						{#if live.text}<div class="text"><AgentReply text={live.text} streaming fileHref={named} fileSrc={src} {referenceChip} {objectChip} /></div>{/if}
						<!-- The run card as it goes, with the step it is on; before the first tool, the step alone. -->
						{#if live.card}
							<ItemRunCard card={{ ...live.card, provider: live.card.provider ?? provider }} {folder} title={`${agentName}'s turn`} step={live.step} />
						{:else}
							<div class="p-livestep" data-conv-live-step><Spinner size="sm" /><span class="p-livestep-text">{live.step ?? "Thinking"}</span></div>
						{/if}
					</div>
				</article>
			{/if}
		{/if}
		</RefHover>
		</div>
	</div>
	<div class="float" bind:clientHeight={barHeight}>
		{#if !atEnd}<div class="latest"><Button size="sm" variant="secondary" icon="arrow-down" onclick={jump} data-conv-latest>Latest</Button></div>{/if}
		{#if bar}{@render bar()}{/if}
	</div>
	</div>

	<Composer
		{...composer}
		{placeholder}
		{files}
		{objects}
		model={audience === "agent" ? model : null}
		compact={phone}
		label={audience === "agent" ? `Message to ${agentName}` : "Message to the team"}
		submitLabel={audience === "agent" ? "Send" : "Post"}
		submitVariant={bar ? "secondary" : "primary"}
		rows={1}
		onSubmit={send}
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
						{ value: "agent", label: "To the agent", icon: "bot", disabled: !hasAgent && !starts },
						{ value: "team", label: "To the team", icon: "users" },
					]}
					onchange={(v) => onaudience(v as Audience)}
				/>
				<span class="p-c3 hint">{audience === "agent" ? (starts ? "Starts the work on your account" : "Queues a turn on your account") : "People only: no turn"}</span>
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
</section>

{#if menu}
	{@const entry = menu.entry}
	<Menu anchor={menu.anchor} point={menu.point} label="Message actions" class="p-ctx" data={{ "data-conv-menu": "" }} onclose={() => (menu = null)}>
		{#if oncopytext}<MenuItem icon="copy" onselect={() => choose(() => oncopytext(entry.text))}>Copy text</MenuItem>{/if}
		{#if oncopylink}<MenuItem icon="link" onselect={() => choose(() => oncopylink(entry.id))}>Copy link</MenuItem>{/if}
		{#if menuCard && menuCard.status !== "running"}
			{#if menuCard.diff && onapprovediff}
				<MenuDivider />
				<MenuItem icon="check" onselect={() => choose(onapprovediff)}>Approve diff</MenuItem>
				{#if onrequestchanges}<MenuItem icon="message-square" onselect={() => choose(onrequestchanges)}>Request changes</MenuItem>{/if}
			{/if}
			{#if menuCard.status === "failed" && onfollowup}{@const card = menuCard}<MenuItem icon="corner-down-right" onselect={() => choose(() => onfollowup(card))}>Follow up</MenuItem>{/if}
		{/if}
	</Menu>
{/if}

<style>
	.conv {
		flex: 1;
		min-height: 0;
	}
	/* The log with what floats over its end. */
	.view {
		position: relative;
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	/* One readable measure for the talk, the bar and the composer, however wide the page. */
	.column,
	.float > :global(*),
	.conv > :global(.foot) {
		width: 100%;
		max-width: 920px;
		margin-inline: auto;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	.float {
		position: absolute;
		inset: auto 0 0;
		padding: 0 var(--s3);
		pointer-events: none;
	}
	.float > :global(*) {
		pointer-events: auto;
	}
	.float > .latest {
		position: absolute;
		inset: auto 0 100%;
		display: flex;
		justify-content: center;
		pointer-events: none;
	}
	.latest > :global(*) {
		pointer-events: auto;
	}
	.landed {
		background: var(--accent-soft);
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
	.mark {
		flex: none;
		width: 24px;
		margin-top: 2px;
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
	/* A long path, a long line of code or a wide picture stays inside the column. */
	.text {
		min-width: 0;
		margin-bottom: var(--s2);
		overflow-wrap: anywhere;
	}
	.text:last-child {
		margin-bottom: 0;
	}
	.text :global(pre),
	.text :global(table) {
		max-width: 100%;
		overflow-x: auto;
	}
	.text :global(img),
	.text :global(video) {
		max-width: 100%;
		height: auto;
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
		width: calc(100% - 2 * var(--s3));
		margin-bottom: var(--s3);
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
		width: calc(100% - 2 * var(--s2));
		margin-bottom: var(--s2);
	}
</style>
