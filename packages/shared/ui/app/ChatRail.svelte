<script lang="ts">
	/*
	 * The chat column collapsed, as the left sidebar collapses: a rail with the button that opens it again, + for a new
	 * chat, and one avatar per chat with a dot for what its agent is doing. An avatar opens the column on that chat.
	 */
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import { chatTabState, type ChatTab } from "./ChatTabs.svelte";

	interface Props {
		tabs: ChatTab[];
		selected: string | null;
		/** Opens the column again. */
		onexpand: () => void;
		/** Opens the column on that chat. */
		onselect: (id: string) => void;
		/** + under the open button. Without it there is none. */
		onnew?: () => void;
		busy?: boolean;
		/** The keys that open it, for the tooltip. */
		shortcut?: string;
	}

	let { tabs, selected, onexpand, onselect, onnew, busy = false, shortcut }: Props = $props();

	const DOT = { info: "bg-info-text", warn: "bg-warn", danger: "bg-danger" } as const;
</script>

<nav aria-label="Chats" class="flex h-full w-14 flex-none flex-col items-center gap-1 overflow-y-auto bg-surface py-2" data-sidebar="right" data-chat-rail>
	<IconButton label="Show the chat" {shortcut} onclick={onexpand}><Icon name="panel-right" size={20} /></IconButton>
	{#if onnew}<span class="flex" data-chat-rail-new><IconButton label="New chat" disabled={busy} onclick={onnew}><Icon name="plus" size={18} /></IconButton></span>{/if}
	<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
	{#each tabs as tab (tab.id)}
		{@const state = chatTabState(tab)}
		{@const active = tab.id === selected}
		{@const name = tab.mine ? tab.label : (tab.title ? `${tab.owner}: ${tab.title}` : tab.owner)}
		<button
			type="button"
			aria-label={state ? `${name}, ${state.label}` : name}
			aria-current={active ? "true" : undefined}
			data-tip={state ? `${name} · ${state.label}` : name}
			class={cx("relative grid size-10 flex-none place-items-center rounded-control border-none", active ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")}
			data-chat-rail-tab={tab.id}
			data-chat-rail-state={state?.tone}
			onclick={() => onselect(tab.id)}
		>
			<Avatar name={tab.owner} seed={tab.ownerId} size={26} letters={1} ring={active} />
			{#if state}
				<span class={cx("absolute right-1 top-1 size-2.5 rounded-full ring-2 ring-surface", DOT[state.tone])} aria-hidden="true"></span>
			{:else if tab.unread}
				<span class="absolute right-1 top-1 size-2.5 rounded-full bg-accent ring-2 ring-surface" aria-hidden="true"></span>
			{/if}
		</button>
	{/each}
</nav>
