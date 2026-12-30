<script lang="ts">
	/* The docs header's search: a field on a wide window, an icon under 900px. Either opens the palette (the layout's). */
	import { Icon, IconButton } from "@yard/shared/ui";

	interface Props {
		/** `field` from 900px up, `icon` below. */
		variant: "field" | "icon";
		open: boolean;
		onopen: () => void;
	}

	let { variant, open, onopen }: Props = $props();
</script>

{#if variant === "field"}
	<button
		type="button"
		class="flex h-10 w-[320px] min-w-0 items-center gap-2 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-3 text-left text-(length:--text-md)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) max-[899px]:hidden"
		aria-label="Search the docs"
		aria-keyshortcuts="/"
		aria-haspopup="dialog"
		aria-expanded={open}
		data-docs-search
		onclick={onopen}
	>
		<Icon name="search" size={16} class="flex-none" />
		<span class="min-w-0 flex-1 truncate">Search the docs</span>
		<kbd class="flex-none rounded-(--r-2) border border-line-strong px-1.5 text-(length:--text-sm)/(--lh)" aria-hidden="true">/</kbd>
	</button>
{:else}
	<IconButton label="Search the docs" shortcut="/" size={44} class="min-[900px]:hidden" haspopup="dialog" expanded={open} data-docs-search-icon onclick={onopen}>
		<Icon name="search" size={18} />
	</IconButton>
{/if}
