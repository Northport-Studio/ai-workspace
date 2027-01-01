<script lang="ts">
	/*
	 * One line of Chat (W36): the author's avatar, name, time and agent badge (only on the first of a run, `cont`
	 * hides them), the text, its files, its reactions, its thread's summary and, on hover, the actions bar. Editing
	 * swaps the text for a box: Enter saves, Esc leaves it.
	 */
	import type { ConversationMessageDto } from "@yard/shared/contract";
	import { AttachmentCard, Avatar, Badge, Button, Icon, MessageHoverBar, Popover, QUICK_REACTIONS, ReactionBar, SharedCard, ThreadSummary } from "@yard/shared/ui";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import { replyChips } from "#lib/chat/message-mentions.ts";
	import type { ObjectChipPlace } from "#lib/chat/object-references.ts";
	import { messageFileName } from "#lib/messages/messages.svelte.ts";
	import { clock } from "./chat-model.ts";
	import { modelFormat } from "#lib/model/model-file.ts";
	import ModelPreview from "#lib/model/ModelPreview.svelte";
	import ChatRunCard from "./ChatRunCard.svelte";
	import DocPicker from "#lib/library/DocPicker.svelte";
	import type { DocInsert } from "#lib/prototypes/doc-insert.svelte.ts";
	import { agentChoices, pullRefs, runRefs, sharedRefs, type MessageCards } from "./message-cards.ts";

	interface Props {
		message: ConversationMessageDto;
		/** Follows a line by the same author within minutes: no avatar or name. */
		cont?: boolean;
		mine: boolean;
		/** The thread's first message, drawn at the top of the thread: no thread summary, no Reply. */
		root?: boolean;
		/** This line's thread is the one open. */
		threadOpen?: boolean;
		threadHref?: string;
		/** Is edited now (↑ in the composer). */
		editing?: boolean;
		fileSrc: (path: string) => string;
		attachmentKind: (path: string) => "image" | "video" | "file";
		onreact: (emoji: string) => void;
		onreply?: () => void;
		onask: () => void;
		onlink: () => void;
		onitem: () => void;
		oncopy: () => void;
		onpin: () => void;
		onunread: () => void;
		onedit: (body: string) => void;
		ondelete: () => void;
		/** Starts or leaves editing. */
		oneditstart: (on: boolean) => void;
		onopenfile?: (path: string) => void;
		/** A search hit or a pin just opened here: marked for a moment. */
		found?: boolean;
		/** Run cards, Shared from Inbox and an agent's choice buttons; without it the text shows alone. */
		cards?: MessageCards;
		/** Insert into a doc (⋯): left out where the conversation is in no project. */
		ondoc?: () => void;
		/** The project's docs to pick from, hung from this line, while this message is going into a doc. */
		docPick?: DocInsert | null;
		/** Where the conversation is: `[[run:…]]`, `[[doc:…]]`, `[[item:…]]` and the like draw as chips opening there. */
		place?: ObjectChipPlace | null;
	}

	let { place = null, cards, ondoc, docPick = null, found = false, message, cont = false, mine, root = false, threadOpen = false, threadHref, editing = false, fileSrc, attachmentKind, onreact, onreply, onask, onlink, onitem, oncopy, onpin, onunread, onedit, ondelete, oneditstart, onopenfile }: Props = $props();

	let reactAt = $state<HTMLElement | null>(null); // ui-state: the Add reaction picker's anchor
	let line = $state<HTMLElement | null>(null); // ui-state: the line, which the docs picker hangs from
	let draft = $state(""); // ui-state: the edit box's text while editing
	const deleted = $derived(!!message.deletedAt);
	// What the line carries besides its text: shared Inbox threads, runs, an agent's question as buttons.
	const shared = $derived(cards ? sharedRefs(message.body) : { shared: [], text: message.body });
	const choices = $derived(cards && message.byAgent ? agentChoices(shared.text) : null);
	const shown = $derived(choices?.text ?? shared.text);
	const runs = $derived(cards ? runRefs(message.body) : []);
	const pulls = $derived(cards ? pullRefs(message.body) : []);
	// The same chips as an item's conversation: references and registry objects open in this conversation's place.
	const chips = $derived(replyChips(place));
	let chosen = $state<string | null>(null); // ui-state: the choice just sent (the buttons stop)

	async function choose(option: string) {
		if (!cards || chosen) return;
		chosen = option;
		if (!(await cards.choose(option))) chosen = null;
	}

	function startEdit() {
		draft = message.body;
		oneditstart(true);
	}

	$effect(() => {
		if (editing) draft = message.body;
	});

	function editKey(event: KeyboardEvent) {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			oneditstart(false);
		} else if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			const body = draft.trim();
			if (body && body !== message.body) onedit(body);
			oneditstart(false);
		}
	}

	const focus = (node: HTMLTextAreaElement) => {
		node.focus();
		node.setSelectionRange(node.value.length, node.value.length);
	};
</script>

<div class="p-msg line" class:cont class:found id="m-{message.id}" data-message={message.id} bind:this={line}>
	<Avatar name={message.author.name} seed={message.author.id} src={message.author.image} square={message.byAgent} size={28} />
	<div class="p-msg-body">
		{#if !cont}
			<div class="p-msg-meta">
				<b>{message.byAgent ? (message.agent?.label ?? message.author.name) : message.author.name}</b>
				{#if message.byAgent}<Badge tone="accent" icon="bot">Agent</Badge>{/if}
				<span class="p-c3 p-num" title={new Date(message.createdAt).toLocaleString()}>{clock(message.createdAt)}</span>
				{#if message.pinnedAt}<span class="p-c3 pin" title="Pinned to the channel">Pinned</span>{/if}
			</div>
		{/if}
		{#if deleted}
			<p class="p-c3 gone">This message was deleted.</p>
		{:else if editing}
			<textarea class="p-input edit" rows="2" aria-label="Edit message" bind:value={draft} onkeydown={editKey} use:focus></textarea>
			<p class="p-c3 hint">Enter saves · Esc cancels</p>
		{:else}
			{#if shown}<AgentReply {fileSrc} text={shown} referenceChip={chips.referenceChip} objectChip={chips.objectChip} />{/if}
			{#if message.editedAt}<span class="p-c3 edited">(edited)</span>{/if}
			{#if cards}
				{#each shared.shared as s (s.thread)}
					<SharedCard from="Inbox" title={s.title} summary={s.summary} source={s.from} time={clock(message.createdAt)} href={cards.inboxHref(s.thread)}>
						{#snippet actions()}
							<Button size="sm" variant="ghost" icon="external-link" href={cards.inboxHref(s.thread)}>Open source</Button>
							<Button size="sm" variant="ghost" icon="circle-dot" onclick={onitem}>Make an issue</Button>
						{/snippet}
					</SharedCard>
				{/each}
				{#each runs as id (id)}
					{@const run = cards.run(id)}
					<ChatRunCard {run} href={run ? cards.runHref(run) : null} playtestHref={run ? cards.playtestHref(run) : null} />
				{/each}
				{#each pulls as pull (pull.key)}
					<div class="p-embed" data-pull-card={pull.key}>
						<div class="p-embed-head"><Icon name="git-pull-request" class="p-i" />Pull request · {pull.repo}</div>
						<div class="p-embed-title">
							<span class="p-ell">#{pull.number}{pull.label ? ` ${pull.label.replace(/^#\d+\s*/, "")}` : ""}</span>
							<span class="p-right">
								{#if pull.url}<Button size="sm" variant="ghost" icon="external-link" href={pull.url} external>Open</Button>{/if}
								{#if cards.makeItem}<Button size="sm" variant="ghost" icon="plus" title="Make an item from PR #{pull.number}" onclick={() => cards.makeItem?.(pull)} data-pull-make-item>Make item</Button>{/if}
							</span>
						</div>
					</div>
				{/each}
				{#if choices}
					<div class="p-hstack choices" role="group" aria-label={choices.question}>
						{#each choices.options as option, i (option)}
							<Button size="sm" variant={i === 0 ? "secondary" : "ghost"} disabled={!!chosen} pressed={chosen === option} onclick={() => void choose(option)}>{option}</Button>
						{/each}
					</div>
				{/if}
			{/if}
		{/if}
		{#if !deleted && message.attachments.length}
			<div class="files">
				{#each message.attachments as path (path)}
					{@const model = modelFormat(path)}
					{#if model}
						<!-- A 3D model: "View in 3D" opens the research viewport here. -->
						<ModelPreview src={fileSrc(path)} format={model} name={messageFileName(path)} />
					{:else}
						<AttachmentCard name={messageFileName(path)} kind={attachmentKind(path)} src={fileSrc(path)} onlink={onlink} onopen={onopenfile ? () => onopenfile(path) : undefined} />
					{/if}
				{/each}
			</div>
		{/if}
		{#if message.reactions.length}
			<ReactionBar reactions={message.reactions} {onreact} onadd={(a) => (reactAt = a)} />
		{/if}
		{#if !root && message.replies > 0 && !message.threadRootId}
			<ThreadSummary replies={message.replies} href={threadHref} open={threadOpen} />
		{/if}
	</div>
	{#if !deleted && !editing}
		<MessageHoverBar {onreact} onreply={root ? undefined : onreply} {onask} {onlink} {onitem} {oncopy} {onpin} pinned={!!message.pinnedAt} {onunread} {ondoc} onedit={mine && !message.byAgent ? startEdit : undefined} ondelete={mine ? ondelete : undefined} />
	{/if}
</div>

{#if docPick?.picking && line}
	<DocPicker insert={docPick} anchor={line} placement="bottom-end" />
{/if}

{#if reactAt}
	<Popover anchor={reactAt} placement="top-start" width={240} padding={8} label="Add reaction" onclose={() => (reactAt = null)}>
		<div class="quick">
			{#each QUICK_REACTIONS as emoji (emoji)}
				<button type="button" class="p-ib" aria-label="React {emoji}" onclick={() => (onreact(emoji), (reactAt = null))}>{emoji}</button>
			{/each}
		</div>
	</Popover>
{/if}

<style>
	.found {
		background: var(--accent-soft);
		transition: background 0.6s;
	}
	.files {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 4px;
	}
	.gone,
	.hint {
		margin: 0;
		font-size: var(--text-sm);
	}
	.edited,
	.pin {
		font-size: var(--text-sm);
	}
	.edit {
		width: 100%;
		min-height: 56px;
		resize: vertical;
		padding: 6px 8px;
		font: inherit;
	}
	.quick {
		display: flex;
		gap: 2px;
	}
	.choices {
		flex-wrap: wrap;
		margin-top: 6px;
	}
	.quick button {
		font-size: var(--text-lg);
	}
</style>
