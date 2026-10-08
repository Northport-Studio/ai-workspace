<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		active: boolean;
		/** Mono counter on the right (workspaces, runners). */
		count?: number | string;
		/** Renders a link instead of a button. */
		href?: string;
		onselect?: () => void;
	}

	let { label, active, count, href, onselect }: Props = $props();

	const classes = $derived(
		cx(
			"flex w-full items-center gap-[10px] rounded-panel px-[10px] py-[8px] text-left text-small transition-colors duration-100",
			active ? "bg-surface-hover text-fg" : "text-fg-muted hover:text-fg",
		),
	);
</script>

{#snippet content()}
	<span class="min-w-0 flex-1 truncate">{label}</span>
	{#if count !== undefined && count !== ""}<span class="font-mono text-small text-fg-muted">{count}</span>{/if}
{/snippet}

{#if href}
	<a {href} class={classes} aria-current={active ? "page" : undefined} onclick={() => onselect?.()}>{@render content()}</a>
{:else}
	<button type="button" class={classes} aria-current={active ? "page" : undefined} onclick={() => onselect?.()}>{@render content()}</button>
{/if}
