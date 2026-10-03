<script lang="ts">
	interface Props {
		done: number;
		total: number;
	}

	let { done, total }: Props = $props();

	const pct = $derived(total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 0);
</script>

<div class="flex items-center gap-[10px] font-mono text-[11.5px] text-ink-5">
	<div class="h-[4px] flex-1 rounded-[2px] bg-paper-fill" role="progressbar" aria-label="Criteria met" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
		<div class="h-[4px] rounded-[2px] bg-accent-strong transition-[width] duration-200" style="width:{pct}%"></div>
	</div>
	<span class="flex-none">{done}/{total} criteria</span>
</div>
