<script lang="ts">
	/*
	 * "Start work ⌘J": the button that floats at the bottom of a doc's or a prototype's page and opens the work composer.
	 * `draft` says a message is waiting in it (the composer was minimised or closed with something written).
	 */
	import Icon from "../Icon.svelte";

	interface Props {
		onclick: () => void;
		/** The words: "Start work", or "Start work · draft" when something waits. */
		label?: string;
		/** A draft is kept in the composer. */
		draft?: boolean;
		/** The shortcut shown at its end. */
		shortcut?: string;
	}

	let { onclick, label = "Start work", draft = false, shortcut = "⌘J" }: Props = $props();
</script>

<button
	type="button"
	class="pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-body font-semibold text-fg shadow-overlay transition-colors duration-150 hover:bg-surface-hover"
	aria-keyshortcuts="Meta+J"
	data-start-work={draft ? "draft" : ""}
	{onclick}
>
	<Icon name="play" size={16} class="flex-none text-accent-text" />{label}
	{#if draft}<span class="size-1.5 flex-none rounded-full bg-accent" aria-label="A draft is kept"></span>{/if}
	<kbd class="rounded-control border border-line px-1.5 font-mono text-small leading-5 text-fg-muted">{shortcut}</kbd>
</button>
