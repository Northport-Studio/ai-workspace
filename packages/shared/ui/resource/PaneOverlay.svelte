<script lang="ts">
	/*
	 * What was opened in a pane, covering just that pane: back, where it is in the stack, Expand to its full page, and
	 * close. Stateless: the stack and Esc are the caller's (`pane.svelte.ts`).
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** The stack, first to last; the last is what shows. */
		crumbs: { key: string; label: string }[];
		onback: () => void;
		onclose: () => void;
		/** Left out for what has no page of its own. */
		onexpand?: () => void;
		/** Back to the crumb at this index. */
		onjump?: (index: number) => void;
		children: Snippet;
	}

	let { crumbs, onback, onclose, onexpand, onjump, children }: Props = $props();
</script>

<div class="absolute inset-0 z-30 flex min-h-0 min-w-0 flex-col bg-bg outline-none" role="region" aria-label={crumbs.at(-1)?.label ?? "Opened here"} tabindex="-1" data-pane-overlay data-pane-depth={crumbs.length}>
	<div class="flex min-h-11 flex-none items-center gap-1 border-b border-line bg-bg px-2 py-1" data-pane-bar>
		<span class="flex flex-none" data-pane-back><IconButton label="Back" size={32} shortcut="Esc" onclick={onback}><Icon name="chevron-left" size={18} /></IconButton></span>
		<nav class="flex min-w-0 flex-1 items-center gap-1 text-(length:--text-sm)/(--lh)" aria-label="Opened here" data-pane-crumbs>
			{#each crumbs as crumb, index (crumb.key)}
				{#if index > 0}<Icon name="chevron-right" size={12} class="flex-none text-(--text-2)" />{/if}
				{#if index === crumbs.length - 1}
					<span class="min-w-0 truncate font-semibold text-fg" aria-current="page" title={crumb.label}>{crumb.label}</span>
				{:else}
					<button type="button" class="min-w-0 max-w-[140px] flex-shrink truncate rounded-(--r-2) border-none bg-transparent px-1 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg hover:underline" title={crumb.label} onclick={() => onjump?.(index)}>{crumb.label}</button>
				{/if}
			{/each}
		</nav>
		{#if onexpand}<span class="flex flex-none" data-pane-expand><IconButton label="Expand to its own tab" size={32} onclick={onexpand}><Icon name="maximize-2" size={16} /></IconButton></span>{/if}
		<span class="flex flex-none" data-pane-close><IconButton label="Close" size={32} onclick={onclose}><Icon name="x" size={16} /></IconButton></span>
	</div>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-pane-body>{@render children()}</div>
</div>
