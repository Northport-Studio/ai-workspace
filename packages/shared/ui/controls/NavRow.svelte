<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		active: boolean;
		/** Counter on the right (workspaces, runners). */
		count?: number | string;
		/** Renders a link instead of a button. */
		href?: string;
		onselect?: () => void;
	}

	let { label, active, count, href, onselect }: Props = $props();

	const classes = $derived(
		cx(
			"flex min-h-9 w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-body transition-colors duration-150",
			active ? "bg-surface-active font-medium text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg",
		),
	);
</script>

{#snippet content()}
	<span class="min-w-0 flex-1 truncate">{label}</span>
	{#if count !== undefined && count !== ""}<span class="text-small text-fg-muted">{count}</span>{/if}
{/snippet}

{#if href}
	<a {href} class={classes} aria-current={active ? "page" : undefined} onclick={() => onselect?.()}>{@render content()}</a>
{:else}
	<button type="button" class={classes} aria-current={active ? "page" : undefined} onclick={() => onselect?.()}>{@render content()}</button>
{/if}
