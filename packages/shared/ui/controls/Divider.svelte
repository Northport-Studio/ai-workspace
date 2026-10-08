<script lang="ts">
	interface Props {
		/** Centered text between the two rules, e.g. "or". */
		label?: string;
	}

	let { label }: Props = $props();
</script>

{#if label}
	<div role="separator" class="flex items-center gap-[10px] text-small text-fg-muted">
		<span class="h-px flex-1 bg-line"></span>{label}<span class="h-px flex-1 bg-line"></span>
	</div>
{:else}
	<div role="separator" class="h-px w-full flex-none bg-line"></div>
{/if}
