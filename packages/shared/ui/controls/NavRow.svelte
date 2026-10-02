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
			"flex w-full items-center gap-[10px] rounded-[8px] px-[10px] py-[8px] text-left text-[13.5px] transition-colors duration-100",
			active ? "bg-hover text-fg" : "text-fg-3 hover:text-fg",
		),
	);
</script>

{#snippet content()}
	<span class="min-w-0 flex-1 truncate">{label}</span>
	{#if count !== undefined && count !== ""}<span class="font-mono text-[11px] text-fg-6">{count}</span>{/if}
{/snippet}

{#if href}
	<a {href} class={classes} aria-current={active ? "page" : undefined} onclick={() => onselect?.()}>{@render content()}</a>
{:else}
	<button type="button" class={classes} aria-current={active ? "page" : undefined} onclick={() => onselect?.()}>{@render content()}</button>
{/if}
