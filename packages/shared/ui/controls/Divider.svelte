<script lang="ts">
	interface Props {
		/** Centered text between the two rules, e.g. "or". */
		label?: string;
	}

	let { label }: Props = $props();
</script>

{#if label}
	<div role="separator" class="flex items-center gap-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span class="p-sep m-0 flex-1"></span>{label}<span class="p-sep m-0 flex-1"></span>
	</div>
{:else}
	<div role="separator" class="p-sep m-0 w-full flex-none"></div>
{/if}
