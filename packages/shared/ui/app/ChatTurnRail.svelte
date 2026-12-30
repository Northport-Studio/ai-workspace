<script lang="ts" module>
	export interface ChatTurn {
		id: string;
		/** The message's first line. */
		label: string;
		time: string;
		/** Named in a chat with several writers. */
		author?: string;
	}
</script>

<script lang="ts">
	/*
	 * The turns of a chat on the left of its feed: one tick per message of a person, evenly spaced so they stay still
	 * while a reply streams. The longer accent-coloured tick is the turn being read; hover or focus says what a turn was, a click
	 * jumps there. Only where a pointer can hover: a tick is too small to tap. One tab stop, the arrows move inside it.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		turns: ChatTurn[];
		/** The turn being read. */
		active: string | null;
		onjump: (id: string) => void;
		/** Brings in earlier messages. Without it (nothing older) there is no chevron. */
		onearlier?: () => void;
		loadingEarlier?: boolean;
	}

	let { turns, active, onjump, onearlier, loadingEarlier = false }: Props = $props();

	const EARLIER = "earlier";

	let nav = $state<HTMLElement>();
	/** Where the arrows have moved to, while focus is on the rail. */
	let cursor = $state<string | null>(null);
	const stop = $derived(cursor && (cursor === EARLIER ? !!onearlier : turns.some((turn) => turn.id === cursor)) ? cursor : (active ?? turns[turns.length - 1]?.id ?? null));

	const describe = (turn: ChatTurn) => `${turn.author ? `${turn.author}: ` : ""}${turn.label} · ${turn.time}`;

	// The active tick stays in view when they do not all fit. By hand: `scrollIntoView` would move the page around it too.
	$effect(() => {
		const tick = active && nav ? nav.querySelector<HTMLElement>("[aria-current='true']") : null;
		if (!nav || !tick) return;
		const view = nav.getBoundingClientRect();
		const at = tick.getBoundingClientRect();
		if (at.top < view.top) nav.scrollTop -= view.top - at.top;
		else if (at.bottom > view.bottom) nav.scrollTop += at.bottom - view.bottom;
	});

	function onkeydown(event: KeyboardEvent) {
		if (event.altKey || event.metaKey || event.ctrlKey) return;
		if (event.key !== "ArrowUp" && event.key !== "ArrowDown" && event.key !== "Home" && event.key !== "End") return;
		const buttons = [...(nav?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const index = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : at + (event.key === "ArrowUp" ? -1 : 1);
		const next = buttons[index];
		if (!next) return;
		event.preventDefault();
		cursor = next.dataset.chatTurnTick ?? EARLIER;
		next.focus();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the arrows move between the buttons inside) -->
<nav
	bind:this={nav}
	aria-label="Turns"
	aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
	class="hidden w-4 flex-none flex-col overflow-y-auto [scrollbar-width:none] [@media(hover:hover)]:flex"
	data-chat-turn-rail
	{onkeydown}
	onfocusout={(event) => {
		if (!nav?.contains(event.relatedTarget as Node | null)) cursor = null;
	}}
>
	<div class="my-auto flex flex-col py-1">
		{#if onearlier}
			<button type="button" aria-label="Load earlier messages" disabled={loadingEarlier} tabindex={stop === EARLIER ? 0 : -1} class="flex h-4 w-4 flex-none cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-(--text-2) hover:text-fg disabled:cursor-default disabled:opacity-60" data-chat-turn-earlier onclick={onearlier}>
				<Icon name="chevron-up" size={12} />
			</button>
		{/if}
		{#each turns as turn (turn.id)}
			{@const current = turn.id === active}
			<button type="button" aria-label={describe(turn)} aria-current={current ? "true" : undefined} data-tip={describe(turn)} tabindex={turn.id === stop ? 0 : -1} class="group/tick flex h-3 w-4 flex-none cursor-pointer items-center border-0 bg-transparent p-0 pl-0.5" data-chat-turn-tick={turn.id} onclick={() => onjump(turn.id)}>
				<span class={cx("block h-0.5 rounded-full transition-colors duration-100", current ? "w-3 bg-accent-text" : "w-2 bg-line-strong group-hover/tick:bg-(--text-2)")}></span>
			</button>
		{/each}
	</div>
</nav>
