<script lang="ts">
	interface Baseline {
		repo: string;
		branch: string;
		sha: string;
		/** Failures the base branch has. */
		count: number;
	}

	interface Props {
		done: number;
		total: number;
		/** The test baselines open criteria were compared against, one per repository: `main@a1b2c3d · 14 failing`. */
		baselines?: Baseline[];
	}

	let { done, total, baselines = [] }: Props = $props();

	const pct = $derived(total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 0);
</script>

<div class="flex flex-col gap-[4px]">
	<div class="flex items-center gap-[10px] font-mono text-[11.5px] text-ink-5">
		<div class="h-[4px] flex-1 rounded-[2px] bg-paper-fill" role="progressbar" aria-label="Criteria met" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
			<div class="h-[4px] rounded-[2px] bg-accent-strong transition-[width] duration-200" style="width:{pct}%"></div>
		</div>
		<span class="flex-none">{done}/{total} criteria</span>
	</div>
	{#if baselines.length}
		<div class="flex flex-wrap justify-end gap-x-[10px] gap-y-[2px] font-mono text-[10.5px] text-ink-5" data-criteria-baseline>
			{#each baselines as b (b.repo)}
				<span title={`Open criteria were compared against the test baseline of ${b.repo} at ${b.branch}@${b.sha}`}>
					{baselines.length > 1 ? `${b.repo} · ` : ""}baseline {b.branch}@{b.sha.slice(0, 7)} · {b.count} failing
				</span>
			{/each}
		</div>
	{/if}
</div>
