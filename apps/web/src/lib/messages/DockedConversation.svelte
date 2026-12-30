<script lang="ts">
	/*
	 * A conversation in the side panel, beside the page that is open: its messages, newest at the bottom, and a
	 * composer. "Tab" moves it back into a tab, × closes it. A doc passage quoted from the selection menu waits on the
	 * composer as a chip and goes first in the next message. While a chat's range is chosen here, each message has a
	 * tick (or sets where the range starts), earlier ones are dimmed, and a bar says the size with Done and Cancel.
	 * On a phone it is a sheet.
	 */
	import { tick } from "svelte";
	import type { ConversationMessageDto } from "@yard/shared/contract";
	import type { RenderOptions } from "#lib/chat/markdown.ts";
	import { Avatar, Button, Checkbox, Icon, IconButton, Sheet, cx } from "@yard/shared/ui";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import MessageComposer from "./MessageComposer.svelte";
	import type { MessageMentions } from "./message-mentions.svelte.ts";
	import { quoteLabel, rangeMarks, type ConversationDock } from "./dock.svelte.ts";

	interface Props {
		dock: ConversationDock;
		/** "#frontend", "Hannah Lee". */
		label: string;
		mentions?: MessageMentions | null;
		referenceChip?: RenderOptions["referenceChip"];
		phone?: boolean;
		/** Back into a tab of its own. */
		onopentab: () => void;
	}

	let { dock, label, mentions = null, referenceChip, phone = false, onopentab }: Props = $props();

	const view = $derived(dock.view);
	const choosing = $derived(dock.choosing);
	const range = $derived(choosing?.range() ?? null);
	const shown = $derived((view?.messages ?? []).filter((m) => !m.threadRootId || m.alsoInChannel));
	const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	const day = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? " today" : ` ${new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" })}`);

	let list = $state<HTMLElement | null>(null); // ui-state: the list's element
	// New messages, or the panel opening: the newest is in view, unless a message was asked for.
	$effect(() => {
		void shown.length;
		const at = dock.focus;
		void tick().then(() => {
			const target = at ? list?.querySelector<HTMLElement>(`[data-docked-message="${CSS.escape(at)}"]`) : null;
			if (target) target.scrollIntoView({ block: "center" });
			else if (list) list.scrollTop = list.scrollHeight;
		});
	});
</script>

{#snippet message(m: ConversationMessageDto)}
	{@const marks = range ? rangeMarks(range, m.seq) : null}
	{#if marks?.start}
		<div class="flex items-center gap-2 py-1 text-(length:--text-sm)/(--lh) font-medium text-accent-text" data-range-start>
			<span class="h-px flex-1 bg-accent"></span>Start here · {time(m.createdAt)}{day(m.createdAt)}<span class="h-px flex-1 bg-accent"></span>
		</div>
	{/if}
	<article
		class={cx("group flex gap-2.5 rounded-(--r-2) px-2 py-1.5", m.id === dock.focus && "bg-(--press)/60", marks?.included && "bg-accent-subtle")}
		data-docked-message={m.id}
		data-included={marks ? String(marks.included) : undefined}
	>
		{#if choosing && range}
			<div class="flex-none pt-0.5">
				<Checkbox checked={marks?.ticked ?? false} label={range.kind === "from" ? `Start at ${m.author.name}'s message` : `Include ${m.author.name}'s message`} onchange={() => dock.pick(m.seq)} />
			</div>
		{/if}
		<Avatar name={m.author.name} seed={m.author.id} size={24} src={m.author.image ?? undefined} />
		<div class="min-w-0 flex-1">
			<div class="flex items-baseline gap-1.5 text-(length:--text-sm)/(--lh)">
				<span class="font-medium text-fg">{m.agent ? m.agent.label : m.author.name}</span>
				<span class="text-(--text-2)">{relativeTime(m.createdAt)}</span>
			</div>
			{#if m.deletedAt}
				<p class="text-(length:--text-md)/(--lh) italic text-(--text-2)">Message deleted</p>
			{:else}
				<div class="break-words text-(length:--text-md)/(--lh)" data-message-body><AgentReply text={m.body} {referenceChip} /></div>
				{#if m.attachments.length}<p class="mt-0.5 flex items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)"><Icon name="paperclip" size={11} />{m.attachments.length} file{m.attachments.length === 1 ? "" : "s"}</p>{/if}
				{#if m.replies}<p class="mt-0.5 text-(length:--text-sm)/(--lh) font-medium text-accent-text">{m.replies} {m.replies === 1 ? "reply" : "replies"}{marks?.included ? " · included" : ""}</p>{/if}
			{/if}
		</div>
	</article>
{/snippet}

{#snippet body()}
	{#if choosing}
		<div class="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-accent-subtle px-3 py-2 text-(length:--text-sm)/(--lh)" data-dock-choosing>
			<span class="min-w-[12rem] flex-1 font-medium text-fg">Choosing messages for {choosing.forLabel}</span>
			<span class="text-(--text-2)" data-dock-choosing-size>{choosing.size()}</span>
			<Button size="xs" variant="ghost" onclick={() => dock.cancel()}>Cancel</Button>
			<Button size="xs" variant="primary" onclick={() => dock.done()} data-dock-choosing-done>Done</Button>
		</div>
		<p class="flex-none px-3 pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{range?.kind === "from" ? "Tick a message to start there: it and everything after it go in, with their threads." : "Tick the messages to include; their threads come with them."}</p>
	{/if}
	<div bind:this={list} class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2" data-dock-messages>
		{#if view?.more}<Button variant="ghost" size="xs" onclick={() => view.load(view.messages[0]?.seq)}>Earlier messages</Button>{/if}
		<div class="flex-1"></div>
		{#each shown as m (m.id)}{@render message(m)}{:else}
			{#if view?.loaded}<p class="px-2 text-(length:--text-md)/(--lh) text-(--text-2)">No messages yet.</p>{/if}
		{/each}
	</div>
	{#if view && !choosing}
		<footer class="flex-none border-t border-line p-2" data-dock-composer>
			{#if view.error}<p class="mb-1.5 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</p>{/if}
			{#if dock.quote}
				<span class="mb-1.5 inline-flex max-w-full items-center gap-1 rounded-(--r-2) border border-line bg-bg-subtle px-2 py-0.5 text-(length:--text-sm)/(--lh)" data-dock-quote>
					<span class="font-medium text-(--text-2)">¶ Quoting</span>
					<span class="min-w-0 truncate">{quoteLabel(dock.quote)}</span>
					<span class="flex-none text-(--text-2)">· {dock.quote.docTitle}</span>
					<button type="button" class="flex-none text-(--text-2) hover:text-fg" aria-label="Remove the quote" onclick={() => (dock.quote = null)}><Icon name="x" size={11} /></button>
				</span>
			{/if}
			<MessageComposer value={view.draft} placeholder={dock.quote ? `Message ${label} about the quote` : `Message ${label}… select text in a doc to quote it`} {mentions} oninput={(value) => (view.draft = value)} onsend={() => void dock.send()} attachments={view.attachments} uploading={view.uploading} onfiles={(files) => void view.attach(files)} ondetach={(path) => view.detach(path)} />
		</footer>
	{/if}
{/snippet}

{#if phone}
	<Sheet title={label} onclose={() => dock.close()} placement="bottom" data={{ "data-dock": "sheet" }}>
		{#snippet actions()}<Button size="xs" variant="ghost" onclick={onopentab} data-dock-open-tab>Open as a tab</Button>{/snippet}
		<div class="flex h-[70dvh] min-h-0 flex-col">{@render body()}</div>
	</Sheet>
{:else}
	<aside class="flex min-h-0 w-[min(400px,38%)] min-w-[300px] flex-none flex-col border-l border-line bg-bg" aria-label="{label}, docked" data-dock="panel">
		<header class="flex flex-none items-center gap-1 border-b border-line px-3 py-2">
			<Icon name="message-square" size={14} />
			<h2 class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-semibold">{label}</h2>
			<Button size="xs" variant="ghost" onclick={onopentab} data-dock-open-tab><Icon name="external-link" size={12} />Tab</Button>
			<IconButton label="Close the side panel" size={26} variant="bare" onclick={() => dock.close()}><Icon name="x" size={13} /></IconButton>
		</header>
		{@render body()}
	</aside>
{/if}
