<script lang="ts" module>
	export interface ChatTab {
		id: string;
		/** "You" for the person's own chat, otherwise the owner's name. */
		label: string;
		/** Whose chat it is: the avatar's letters and colour. */
		owner: string;
		ownerId: string;
		mine: boolean;
		/** The agent is working in it. */
		running?: boolean;
		/** Started from someone else's chat: whose. */
		from?: string | null;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		tabs: ChatTab[];
		selected: string | null;
		onselect: (id: string) => void;
	}

	let { tabs, selected, onselect }: Props = $props();

	/** Arrow keys move between tabs, as in any tab list. */
	function keydown(event: KeyboardEvent, index: number) {
		const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		if (!step || tabs.length < 2) return;
		event.preventDefault();
		const next = tabs[(index + step + tabs.length) % tabs.length]!;
		onselect(next.id);
		(event.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-chat-tab="${next.id}"]`)?.focus();
	}
</script>

<div role="tablist" aria-label="Chats" class="flex min-w-0 flex-none items-center gap-[4px] overflow-x-auto border-b border-line-faint px-[10px] py-[6px] [scrollbar-width:none]" data-chat-tabs>
	{#each tabs as tab, index (tab.id)}
		{@const active = tab.id === selected}
		<button
			type="button"
			role="tab"
			aria-selected={active}
			tabindex={active ? 0 : -1}
			title={tab.from ? `${tab.mine ? "Your" : `${tab.owner}'s`} chat, started from ${tab.from}'s` : tab.mine ? "Your chat" : `${tab.owner}'s chat`}
			data-chat-tab={tab.id}
			data-chat-tab-mine={tab.mine ? "" : undefined}
			class={cx(
				"inline-flex max-w-[160px] flex-none items-center gap-[6px] rounded-[7px] border py-[3px] pl-[4px] pr-[9px] text-[11.5px] transition-colors duration-100",
				active ? "border-line-3 bg-hover-2 text-fg" : "border-transparent bg-transparent text-fg-3 hover:bg-hover hover:text-fg-2",
			)}
			onclick={() => onselect(tab.id)}
			onkeydown={(event) => keydown(event, index)}
		>
			<Avatar name={tab.owner} seed={tab.ownerId} size={18} letters={1} />
			<span class="min-w-0 truncate font-medium">{tab.label}</span>
			{#if tab.from}<span class="flex-none text-[10px] text-fg-5" aria-hidden="true">↳</span>{/if}
			{#if tab.running}<span class="h-[6px] w-[6px] flex-none animate-pulse rounded-full bg-accent" aria-label="working"></span>{/if}
		</button>
	{/each}
</div>
