<script lang="ts">
	import DragHandle from "../resource/DragHandle.svelte";
	import { resourceDrag } from "../resource/view.ts";
	/*
	 * Every chat as a list, in place of the feed: one row each, with whose it is, when it was last active and what
	 * its agent is doing (working, needs you, failed), so many chats can be read at a glance. A row opens that chat.
	 */
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import { chatTabState, type ChatTab } from "./chat-tab.ts";

	interface Props {
		tabs: ChatTab[];
		selected: string | null;
		onselect: (id: string) => void;
		/** The × of a closable row. Without it no row shows one. */
		onclose?: (id: string) => void;
		/** "New chat" at the top. Without it there is none. */
		onnew?: () => void;
		/** A chat is being started or closed: New chat and the × wait. */
		busy?: boolean;
	}

	let { tabs, selected, onselect, onclose, onnew, busy = false }: Props = $props();

	const working = $derived(tabs.filter((tab) => tab.running).length);
	const waiting = $derived(tabs.filter((tab) => !tab.running && tab.attention === "waiting").length);

	function meta(tab: ChatTab): string {
		const whose = tab.mine ? "You" : tab.owner;
		return [tab.from ? `${whose}, from ${tab.from}'s chat` : whose, tab.when].filter(Boolean).join(" · ");
	}

	/** Up and down move between rows. */
	function keydown(event: KeyboardEvent) {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		const rows = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-chat-list-row]")];
		const at = rows.indexOf(document.activeElement as HTMLElement);
		if (at < 0) return;
		event.preventDefault();
		rows[Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
	}
</script>

<div class="flex min-h-0 flex-1 flex-col" data-chat-list>
	<div class="flex min-h-10 flex-none items-center gap-2 px-4 py-1.5">
		<h3 class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">All chats<span class="font-normal" data-chat-list-count>{tabs.length}</span></h3>
		{#if working}<Status variant="plain" tone="info" label="{working} working" />{/if}
		{#if waiting}<Status variant="plain" tone="warn" label="{waiting} {waiting === 1 ? 'needs' : 'need'} you" />{/if}
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<ul class="m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto px-2 pb-2" aria-label="Chats" onkeydown={keydown}>
		{#if onnew}
			<li class="flex">
				<button type="button" disabled={busy} class="flex min-h-10 w-full items-center gap-2.5 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-md)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg disabled:opacity-50 max-sm:min-h-11" data-chat-list-new onclick={() => onnew?.()}>
					<span class="grid size-7 flex-none place-items-center"><Icon name="plus" size={16} /></span>
					New chat
				</button>
			</li>
		{/if}
		{#each tabs as tab (tab.id)}
			{@const active = tab.id === selected}
			{@const state = chatTabState(tab)}
			{@const closes = !!onclose && !!tab.closable}
			<li class={cx("group relative flex cursor-grab items-center rounded-(--r-2) transition-colors duration-150", active ? "bg-(--press)" : "hover:bg-(--hover)")} {...resourceDrag({ kind: "chat", id: tab.id, label: tab.title ?? tab.label })}>
				<button
					type="button"
					aria-current={active ? "true" : undefined}
					title={tab.title ?? undefined}
					class="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 border-none bg-transparent py-1.5 pl-2 pr-2 text-left text-inherit"
					data-chat-list-row={tab.id}
					data-chat-list-state={state?.tone}
					onclick={() => onselect(tab.id)}
				>
					<Avatar name={tab.owner} seed={tab.ownerId} size={28} letters={1} />
					<span class="flex min-w-0 flex-1 flex-col">
						<span class={cx("min-w-0 truncate text-(length:--text-md)/(--lh)", active || tab.unread ? "font-semibold text-fg" : "text-fg")}>{tab.mine ? tab.label : (tab.title ?? tab.label)}</span>
						<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{meta(tab)}</span>
					</span>
					{#if state}<Status variant="plain" tone={state.tone} label={state.label} />{/if}
					{#if tab.unread}<span class="grid h-5 min-w-5 flex-none place-items-center rounded-full bg-accent px-1.5 text-(length:--text-sm)/(--lh) font-semibold text-accent-contrast" aria-label="{tab.unread} unread" data-chat-list-unread>{tab.unread}</span>{/if}
				</button>
				{#if closes}
					<button
						type="button"
						aria-label="Close chat: {tab.label}"
						data-tip="Close chat"
						disabled={busy}
						class="mr-1 inline-grid size-7 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) opacity-0 transition-colors duration-150 hover:bg-(--hover) hover:text-fg focus-visible:opacity-100 disabled:opacity-50 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
						data-chat-list-close={tab.id}
						onclick={() => onclose?.(tab.id)}
					>
						<Icon name="x" size={14} />
					</button>
				{/if}
			<DragHandle />
			</li>
		{/each}
	</ul>
</div>
