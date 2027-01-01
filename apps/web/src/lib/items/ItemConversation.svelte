<script lang="ts">
	/*
	 * An item's Conversation tab (step W10), on Pane's chat column: one stream of the agent's turns and the team's
	 * messages (`.p-msg`), handover lines between them, shared chat summaries as cards, the turn in progress, and the
	 * composer at the foot with "To the agent / To the team". Stateless: `ItemConversation` and `ComposerState` hold it.
	 */
	import { untrack, type ComponentProps, type Snippet } from "svelte";
	import { plural } from "@yard/shared";
	import { goto } from "$app/navigation";
	import { Alert, AttachmentCard, Avatar, Button, EmptyState, Icon, Segmented, Skeleton, Spinner } from "@yard/shared/ui";
	import AgentReply from "#lib/chat/AgentReply.svelte";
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
	import { LogEnd } from "./log-end.ts";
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
		/** The agent's chat could not be read: the people's messages are all there is. */
		agentFailed?: boolean;
		me?: string | null;
		fileHref?: (path: string) => string | null;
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
		/** Over the stream: the storage box, plan summary, outputs. */
		head?: Snippet;
		phone?: boolean;
		/** An agent turn's run card: Approve diff (opens the Changes tab) and Request changes. */
		onapprovediff?: () => void;
		onrequestchanges?: () => void;
		/** A failed turn's run card: Follow up (puts what to do next in the composer). */
		onfollowup?: (card: RunCardView) => void;
	}

	let { entries, status, error = null, live = null, audience, hasAgent, agentName = "the agent", agentFailed = false, me = null, fileHref, fileSrc, workspaceId = null, place = null, examples = null, fold = 30, onaudience, onretry, composer, onsend, files = null, objects = null, model = null, head, phone = false, onapprovediff, onrequestchanges = () => onaudience("agent"), onfollowup }: Props = $props();
	// The composer is always on (spec D5).
	const composerOff = false;

	let first = $state<string | null>(null); // ui-state: the first entry shown under "n earlier" ("": all are), null until drawn
	const end = new LogEnd();

	const folded = $derived(Math.max(0, entries.length - fold));
	// Set once drawn: new entries at the end do not push drawn ones under the fold.
	const hidden = $derived.by(() => {
		if (first === "") return 0;
		const at = first === null ? -1 : entries.findIndex((entry) => entry.id === first);
		return at < 0 ? folded : at;
	});
	const shown = $derived(entries.slice(hidden));
	const placeholder = $derived(audience === "agent" ? `Reply to ${agentName}, @ to bring in another agent` : "Write to the team, @ to mention, # to link an object");

	$effect(() => {
		const drawn = status === "ready";
		untrack(() => {
			first = drawn ? (hidden > 0 ? (shown[0]?.id ?? "") : "") : null;
			end.draw(drawn);
		});
	});

	const href = (path: string) => fileHref?.(path) ?? null;
	// A `[[kind:target]](label)` the composer wrote (a doc, a prototype, a file, a link) reads as its chip.
	const referenceChip = (ref: Parameters<typeof referenceChipOf>[0]) => referenceChipOf(ref, { fileHref: href, place: place ?? undefined });
	// `[[run:…]]`, `[[example:…]]`, `[[file:…]]` and the other objects `#` links, as chips with hover previews.
	const objectChip = (ref: ObjectReference) => (place ? objectReferenceChip(ref, { ...place, fileHref: href }) : null);
	const exampleHref = (id: string) => (place?.scope ? objectReferenceHref("example", id, place) : null);
	const html = (text: string) => renderMarkdown(text, { referenceChip, objectChip, workspaceUrl: fileSrc });
	const src = (path: string) => fileSrc?.(path) ?? null;
</script>

<section class="p-chat conv" class:phone data-item-conversation={status}>
	<div class="p-chat-log" data-log>
		<RefHover {workspaceId}>
		<div class="log" {@attach end.attach}>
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
		{:else if entries.length === 0 && !live && !agentFailed}
			<EmptyState title="Nothing said yet" icon="message-square">
				{hasAgent ? `Write to ${agentName} or the team below.` : "Write to the team below, or Start work to bring in an agent."}
			</EmptyState>
		{:else}
			{#if hidden > 0}
				<div class="fold"><Button variant="ghost" size="sm" icon="chevron-up" onclick={() => (first = "")} data-conv-earlier>{hidden} earlier</Button></div>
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
							<!-- As Chat draws a reply: pictures, ```view cards, references as chips. -->
							{#if entry.text || (entry.kind === "turn" && entry.images?.length)}<div class="text"><AgentReply text={entry.text} moreImages={entry.kind === "turn" ? entry.images : undefined} fileHref={href} fileSrc={src} {referenceChip} {objectChip} {examples} {exampleHref} version={entry.id} /></div>{/if}
							{#if entry.kind === "turn" && entry.card}
								{@const card = entry.card}
								<ItemRunCard {card} title={`${agentName}'s turn`} {onapprovediff} {onrequestchanges} onfollowup={onfollowup ? () => onfollowup(card) : undefined} />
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
					<span class="bot"><Icon name="bot" size={14} /></span>
					<div class="p-msg-body">
						<div class="p-msg-meta"><b>{agentName}</b><span class="p-c3">working</span></div>
						{#if live.text}<div class="text"><AgentReply text={live.text} streaming fileHref={href} fileSrc={src} {referenceChip} {objectChip} /></div>{/if}
						<!-- The run card as it goes, with the step it is on; before the first tool, the step alone. -->
						{#if live.card}
							<ItemRunCard card={live.card} title={`${agentName}'s turn`} step={live.step} />
						{:else}
							<div class="p-livestep" data-conv-live-step><Spinner size="sm" /><span class="p-livestep-text">{live.step ?? "Thinking"}</span></div>
						{/if}
					</div>
				</article>
			{/if}
			{#if agentFailed}
				<div class="pad" data-conv-agent-failed>
					<Alert tone="danger" title={`The chat with ${agentName} could not be read`}>
						The team's messages are shown.
						{#snippet action()}{#if onretry}<Button size="sm" onclick={onretry}>Try again</Button>{/if}{/snippet}
					</Alert>
				</div>
			{/if}
		{/if}
		</div>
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
		onSubmit={() => {
			end.follow();
			onsend();
		}}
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
		display: flex;
		flex: none;
		flex-direction: column;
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
	/* A long path, a long line of code or a wide picture stays inside the column. */
	.text {
		min-width: 0;
		overflow-wrap: anywhere;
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
