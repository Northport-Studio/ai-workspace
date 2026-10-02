<script lang="ts">
	interface Props {
		href?: string;
		/** Hide the wordmark and show only the ring. */
		markOnly?: boolean;
	}

	let { href, markOnly = false }: Props = $props();
</script>

{#snippet mark()}
	<span class="box-content h-[15px] w-[15px] flex-none rounded-full border-2 border-fg"></span>
	{#if !markOnly}<span class="text-[15px] font-semibold text-fg">Horus</span>{/if}
{/snippet}

{#if href}
	<a {href} class="flex items-center gap-[10px] text-fg" aria-label="Horus">{@render mark()}</a>
{:else}
	<span class="flex items-center gap-[10px]">{@render mark()}</span>
{/if}
