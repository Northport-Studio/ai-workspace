<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import { setRefDrag, type WorkRef } from "./composer/work.ts";

	export interface ChatTab {
		id: string;
		/** What the conversation is called for the person's own chats, otherwise the owner's name. */
		label: string;
		/** How the conversation started, for the tooltip of someone else's chat. */
		title?: string | null;
		/** Whose chat it is: the avatar's letters and colour. */
		owner: string;
		ownerId: string;
		mine: boolean;
		/** The agent is working in it. */
		running?: boolean;
		/** The agent runs as its own CLI in a terminal session: what is sent here is typed into it. */
		terminal?: boolean;
		/** Started from someone else's chat: whose. */
		from?: string | null;
		/** It can be closed: the person's own, with no agent working in it. */
		closable?: boolean;
		/** The agent stopped to ask something, or its turn failed: shown on the list and the rail. */
		attention?: "waiting" | "error" | null;
		/** Messages that came in since this tab last showed it. */
		unread?: number;
		/** When it was last active, as it is said: "2m ago". */
		when?: string;
		/** Shown instead of the owner's avatar: what the tab is (a project's, a prototype's chat). */
		icon?: IconName;
		/** The icon turns: something is being made. */
		spin?: boolean;
		/** A word after the label: the doc a chat is on when another is open. */
		badge?: string;
		/** A new answer came in that was not seen yet: a dot. */
		fresh?: boolean;
	}

	/** What a chat is doing, as a status: working, needs you, failed. Null when it is idle. */
	export function chatTabState(tab: ChatTab): { label: string; tone: "info" | "warn" | "danger" } | null {
		if (tab.running) return { label: "Working", tone: "info" };
		if (tab.terminal) return { label: "In the terminal", tone: "info" };
		if (tab.attention === "waiting") return { label: "Needs you", tone: "warn" };
		if (tab.attention === "error") return { label: "Failed", tone: "danger" };
		return null;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status from "../Status.svelte";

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

	const describe = (tab: ChatTab) => {
		const whose = tab.from ? `${tab.mine ? "Your" : `${tab.owner}'s`} chat, started from ${tab.from}'s` : tab.mine ? "Your chat" : `${tab.owner}'s chat`;
		return tab.title ? `${whose}: ${tab.title}` : whose;
	};

	let list = $state<HTMLElement>();
	// The tab shown stays in sight: with many, a new one opens past the edge.
	$effect(() => {
		void tabs.length;
		if (selected) list?.querySelector<HTMLElement>(`[data-chat-tab="${selected}"]`)?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
	});

	/** Arrow keys move between tabs, as in any tab list; Delete closes a closable one. */
	function keydown(event: KeyboardEvent, index: number) {
		const tab = tabs[index]!;
		if ((event.key === "Delete" || event.key === "Backspace") && onclose && tab.closable && !busy) {
			event.preventDefault();
			onclose(tab.id);
			return;
		}
		const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		if (!step || tabs.length < 2) return;
		event.preventDefault();
		const next = tabs[(index + step + tabs.length) % tabs.length]!;
		onselect(next.id);
		(event.currentTarget as HTMLElement).closest("[data-chat-tabs]")?.querySelector<HTMLElement>(`[data-chat-tab="${next.id}"]`)?.focus();
	}
</script>

{#snippet newButton()}
		<button
			type="button"
			title="New chat"
			aria-label="New chat"
			disabled={busy}
			data-chat-new-tab
			class="inline-grid size-7 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg disabled:opacity-50"
			onclick={() => onnew?.()}
		>
			<Icon name="plus" size={16} />
		</button>
{/snippet}

<div class={cx("flex min-w-0 flex-none items-center gap-1 border-b border-line pl-2.5 pr-2", tall ? "h-12" : "py-1.5")} data-chat-tabs>
	{#if onnew && newAt === "start"}{@render newButton()}{/if}
	<div bind:this={list} role="tablist" aria-label="Chats" class="flex min-w-0 items-center gap-[4px] overflow-x-auto [scrollbar-width:none]">
		{#each tabs as tab, index (tab.id)}
			{@const active = tab.id === selected}
			{@const closes = !!onclose && !!tab.closable}
			<span
				class={cx(
					"group inline-flex max-w-[180px] flex-none items-center rounded-control border transition-colors duration-150",
					// The open chat is told apart by more than its fill: a border, and its name in the text colour at medium weight.
					active ? "border-line-strong bg-surface-active font-medium text-fg" : "border-transparent bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
				)}
			>
				<button
					type="button"
					role="tab"
					aria-selected={active}
					aria-keyshortcuts={closes ? "Delete" : undefined}
					tabindex={active ? 0 : -1}
					title={describe(tab)}
					data-chat-tab={tab.id}
					data-chat-tab-mine={tab.mine ? "" : undefined}
					draggable={refOf && refOf(tab.id) ? "true" : undefined}
					ondragstart={(event) => {
						const ref = refOf?.(tab.id);
						if (ref) setRefDrag(event.dataTransfer, ref);
					}}
					class={cx("inline-flex min-h-7 min-w-0 items-center gap-1.5 border-none bg-transparent pl-1 text-small text-inherit", closes ? "pr-1" : "pr-2.5")}
					onclick={() => onselect(tab.id)}
					onkeydown={(event) => keydown(event, index)}
				>
					{#if tab.icon}<Icon name={tab.icon} size={14} class={cx("flex-none", tab.spin && "animate-spin")} />{:else}<Avatar name={tab.owner} seed={tab.ownerId} size={18} letters={1} />{/if}
					<span class="min-w-0 truncate">{tab.label}</span>
					{#if tab.badge}<span class="flex-none rounded-control border border-line px-1 text-small font-normal text-fg-muted" data-tab-doc-badge>{tab.badge}</span>{/if}
					{#if tab.fresh}<span class="size-1.5 flex-none rounded-full bg-accent-text" data-tab-new aria-label="New answer"></span>{/if}
					{#if tab.from}<Icon name="branch" size={14} class="flex-none text-fg-muted" />{/if}
					{#if tab.running}<Status variant="icon" tone="info" label="Agent working" />{:else if tab.terminal}<span class="flex" data-chat-tab-terminal><Status variant="icon" tone="info" icon="terminal" label="Running in a terminal" /></span>{:else if tab.attention}{@const state = chatTabState(tab)!}<Status variant="icon" tone={state.tone} label={state.label} />{/if}
				</button>
				{#if closes}
					<!-- A tab list holds only tabs: the × is for the pointer, the keyboard closes the focused tab with Delete. -->
					<button
						type="button"
						title="Close chat"
						aria-label="Close chat: {tab.label}"
						aria-hidden="true"
						tabindex="-1"
						disabled={busy}
						data-chat-tab-close={tab.id}
						class={cx(
							"mr-0.5 inline-grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg disabled:opacity-50",
							!active && "opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
						)}
						onclick={() => onclose?.(tab.id)}
					>
						<Icon name="close" size={14} />
					</button>
				{/if}
			</span>
		{/each}
	</div>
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
