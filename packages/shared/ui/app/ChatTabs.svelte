<script lang="ts" module>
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
		/** Started from someone else's chat: whose. */
		from?: string | null;
		/** It can be closed: the person's own, with no agent working in it. */
		closable?: boolean;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		tabs: ChatTab[];
		selected: string | null;
		onselect: (id: string) => void;
		/** The × of a closable tab. Without it no tab shows one. */
		onclose?: (id: string) => void;
		/** The + after the tabs: another chat of the person's own. Without it there is none. */
		onnew?: () => void;
		/** A chat is being started or closed: the + and the × wait. */
		busy?: boolean;
	}

	let { tabs, selected, onselect, onclose, onnew, busy = false }: Props = $props();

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

	/** Arrow keys move between tabs, as in any tab list. */
	function keydown(event: KeyboardEvent, index: number) {
		const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		if (!step || tabs.length < 2) return;
		event.preventDefault();
		const next = tabs[(index + step + tabs.length) % tabs.length]!;
		onselect(next.id);
		(event.currentTarget as HTMLElement).closest("[data-chat-tabs]")?.querySelector<HTMLElement>(`[data-chat-tab="${next.id}"]`)?.focus();
	}
</script>

<div class="flex min-w-0 flex-none items-center gap-[4px] border-b border-line py-[6px] pl-[10px] pr-[8px]" data-chat-tabs>
	<div bind:this={list} role="tablist" aria-label="Chats" class="flex min-w-0 items-center gap-[4px] overflow-x-auto [scrollbar-width:none]">
		{#each tabs as tab, index (tab.id)}
			{@const active = tab.id === selected}
			{@const closes = !!onclose && !!tab.closable}
			<span
				class={cx(
					"group inline-flex max-w-[170px] flex-none items-center rounded-control border transition-colors duration-100",
					active ? "border-line-strong bg-surface-hover text-fg" : "border-transparent bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
				)}
			>
				<button
					type="button"
					role="tab"
					aria-selected={active}
					tabindex={active ? 0 : -1}
					title={describe(tab)}
					data-chat-tab={tab.id}
					data-chat-tab-mine={tab.mine ? "" : undefined}
					class={cx("inline-flex min-w-0 items-center gap-[6px] border-none bg-transparent py-[3px] pl-[4px] text-small text-inherit", closes ? "pr-[3px]" : "pr-[9px]")}
					onclick={() => onselect(tab.id)}
					onkeydown={(event) => keydown(event, index)}
				>
					<Avatar name={tab.owner} seed={tab.ownerId} size={18} letters={1} />
					<span class="min-w-0 truncate font-medium">{tab.label}</span>
					{#if tab.from}<span class="flex-none text-small text-fg-muted" aria-hidden="true">↳</span>{/if}
					{#if tab.running}<span class="h-[6px] w-[6px] flex-none rounded-full bg-accent" aria-label="working"></span>{/if}
				</button>
				{#if closes}
					<button
						type="button"
						title="Close chat"
						aria-label="Close chat: {tab.label}"
						disabled={busy}
						data-chat-tab-close={tab.id}
						class={cx(
							"mr-[3px] inline-grid h-[18px] w-[18px] flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-100 hover:bg-surface-hover hover:text-fg disabled:opacity-50",
							!active && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
						)}
						onclick={() => onclose?.(tab.id)}
					>
						<Icon name="close" size={10} />
					</button>
				{/if}
			</span>
		{/each}
	</div>
	{#if onnew}
		<button
			type="button"
			title="New chat"
			aria-label="New chat"
			disabled={busy}
			data-chat-new-tab
			class="inline-grid h-[24px] w-[24px] flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-100 hover:bg-surface-hover hover:text-fg disabled:opacity-50"
			onclick={() => onnew?.()}
		>
			<Icon name="plus" size={13} />
		</button>
	{/if}
</div>
