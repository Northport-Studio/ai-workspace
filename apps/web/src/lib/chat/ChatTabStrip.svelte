<script lang="ts">
	/* A panel's conversations: `Tabs` with an owner's avatar, what each is doing, and the panel's own buttons. */
	import { Avatar, chatTabState, cx, Icon, IconButton, setRefDrag, Status, Tabs, type ChatTab, type TabsItem, type WorkRef } from "@yard/shared/ui";

	interface Props {
		tabs: ChatTab[];
		selected: string | null;
		onselect: (id: string) => void;
		/** The × of a closable tab. Without it no tab shows one. */
		onclose?: (id: string) => void;
		/** The + before the tabs: another chat of the person's own. Without it there is none. */
		onnew?: () => void;
		/** A chat is being started or closed: the + and the × wait. */
		busy?: boolean;
		/** The list button at the end: every chat as a list instead of the tabs. Without it there is none. */
		onlist?: () => void;
		/** The list is shown: the list button is pressed. */
		listing?: boolean;
		/** Where + is: before the tabs (the default), or after them. */
		newAt?: "start" | "end";
		/** The history button at the end: earlier chats, hanging from it. Without it there is none. */
		onhistory?: (anchor: HTMLElement) => void;
		/** The history is open: its button is pressed. */
		historyOpen?: boolean;
		/** What the history button says: "Earlier chats", or "All chats by doc" beside a doc. */
		historyLabel?: string;
		/** The last button: the column the tabs head is hidden (⌘.). Without it there is none. */
		oncollapse?: () => void;
		/** Said in the collapse button's tooltip: "⌘.". */
		collapseShortcut?: string;
		/** A strip of its own height (the doc page's column), rather than a row in a panel. */
		tall?: boolean;
		/** A tab dragged onto the work composer adds its chat as context: what it carries. Left out, tabs are not dragged. */
		refOf?: (id: string) => WorkRef | null;
	}

	let { tabs, selected, onselect, onclose, onnew, busy = false, onlist, listing = false, newAt = "start", onhistory, historyOpen = false, historyLabel = "Earlier chats", oncollapse, collapseShortcut, tall = false, refOf }: Props = $props();
	const working = $derived(tabs.filter((tab) => tab.running).length);
	const byId = $derived(new Map(tabs.map((tab) => [tab.id, tab])));

	const describe = (tab: ChatTab) => {
		const whose = tab.from ? `${tab.mine ? "Your" : `${tab.owner}'s`} chat, started from ${tab.from}'s` : tab.mine ? "Your chat" : `${tab.owner}'s chat`;
		return tab.title ? `${whose}: ${tab.title}` : whose;
	};

	const items = $derived(
		tabs.map((tab): TabsItem => ({
			value: tab.id,
			label: tab.label,
			title: describe(tab),
			closable: !!onclose && !!tab.closable && !busy,
			data: { "data-chat-tab": tab.id, "data-chat-tab-mine": tab.mine ? "" : undefined },
			closeData: { "data-chat-tab-close": tab.id, title: "Close chat" },
			ondrag: refOf?.(tab.id)
				? (event) => {
						const ref = refOf?.(tab.id);
						if (ref) setRefDrag(event.dataTransfer, ref);
					}
				: undefined,
		})),
	);
</script>

{#snippet newButton()}
	<button type="button" title="New chat" aria-label="New chat" disabled={busy} data-chat-new-tab class="inline-grid size-7 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg disabled:opacity-50" onclick={() => onnew?.()}>
		<Icon name="plus" size={16} />
	</button>
{/snippet}

{#snippet lead(item: TabsItem)}
	{@const tab = byId.get(item.value)!}
	{#if tab.icon}<Icon name={tab.icon} size={14} class={cx("flex-none", tab.spin && "animate-spin")} />{:else}<Avatar name={tab.owner} seed={tab.ownerId} size={18} letters={1} />{/if}
{/snippet}

{#snippet end(item: TabsItem)}
	{@const tab = byId.get(item.value)!}
	{#if tab.badge}<span class="flex-none rounded-control border border-line px-1 text-small font-normal text-fg-muted" data-tab-doc-badge>{tab.badge}</span>{/if}
	{#if tab.fresh}<span class="size-1.5 flex-none rounded-full bg-accent-text" data-tab-new aria-label="New answer"></span>{/if}
	{#if tab.from}<Icon name="branch" size={14} class="flex-none text-fg-muted" />{/if}
	{#if tab.running}<Status variant="icon" tone="info" label="Agent working" />{:else if tab.terminal}<span class="flex" data-chat-tab-terminal><Status variant="icon" tone="info" icon="terminal" label="Running in a terminal" /></span>{:else if tab.attention}{@const state = chatTabState(tab)!}<Status variant="icon" tone={state.tone} label={state.label} />{/if}
{/snippet}

<div class={cx("flex min-w-0 flex-none items-center gap-1 border-b border-line pl-2.5 pr-2", tall ? "h-12" : "py-1.5")} data-chat-tabs>
	{#if onnew && newAt === "start"}{@render newButton()}{/if}
	<Tabs variant="chat" label="Chats" {items} value={selected ?? ""} onchange={onselect} onclose={onclose} {lead} {end} />
	{#if onnew && newAt === "end"}{@render newButton()}{/if}
	{#if onlist || onhistory || oncollapse}<span class="min-w-0 flex-1"></span>{/if}
	{#if onhistory}
		<IconButton label={historyLabel} size={28} variant="bare" toggle active={historyOpen} onclick={(event) => onhistory?.(event.currentTarget as HTMLElement)}><Icon name="history" size={16} /></IconButton>
	{/if}
	{#if oncollapse}
		<span data-chat-collapse><IconButton label="Hide the chat" shortcut={collapseShortcut} size={28} variant="bare" onclick={() => oncollapse?.()}><Icon name="panel-right" size={16} /></IconButton></span>
	{/if}
	{#if onlist}
		<span class="relative flex flex-none" data-chat-list-toggle>
			<IconButton label={listing ? "Back to the chat" : `All chats (${tabs.length})`} size={28} toggle active={listing} onclick={() => onlist?.()}><Icon name="list" size={16} /></IconButton>
			{#if working && !listing}<span class="pointer-events-none absolute right-0.5 top-0.5 size-2 rounded-full bg-info-text" aria-hidden="true" data-chat-list-working></span>{/if}
		</span>
	{/if}
</div>
