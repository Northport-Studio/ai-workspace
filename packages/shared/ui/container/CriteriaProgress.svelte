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
		/** Criteria ticked through `yard criteria tick`, with the commits they were verified on (`{ repo: sha }`). */
		ticks?: { text: string; commits: Record<string, string> }[];
		/** The last check the agent ran with `yard check`. */
		lastCheck?: { command: string; ok: boolean; exitCode: number; commits: Record<string, string> } | null;
	}

	let { done, total, baselines = [], ticks = [], lastCheck = null }: Props = $props();

	const pct = $derived(total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 0);
	const short = (commits: Record<string, string>) => Object.values(commits).map((sha) => sha.slice(0, 7)).join(" ");
	const repoShort = (commits: Record<string, string>) => Object.entries(commits).map(([repo, sha]) => `${repo}@${sha.slice(0, 7)}`).join(", ");
	/** Each stored tick with its commit, on hover of the count. */
	const tickTitle = $derived(ticks.length ? ticks.map((tick) => `✓ ${tick.text}${Object.keys(tick.commits).length ? ` · ${repoShort(tick.commits)}` : ""}`).join("\n") : undefined);
	const checkLine = $derived(lastCheck ? [lastCheck.command, lastCheck.ok ? "passed" : `failed (exit ${lastCheck.exitCode})`, short(lastCheck.commits)].filter(Boolean).join(" · ") : null);
</script>

<div class="flex flex-col gap-[4px] font-mono text-small text-fg-muted">
	<div class="flex items-center gap-[10px]">
		<div class="h-[4px] flex-1 rounded-control bg-surface-hover" role="progressbar" aria-label="Criteria met" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
			<div class="h-[4px] rounded-control bg-accent-hover transition-[width] duration-200" style="width:{pct}%"></div>
		</div>
		<span class="flex-none" title={tickTitle} data-criteria-ticks={ticks.length || undefined}>{done}/{total} criteria</span>
	</div>
	{#if checkLine}
		<span class={["min-w-0 truncate", lastCheck!.ok ? "text-fg-muted" : "text-danger-text"]} title={lastCheck!.command} data-last-check={lastCheck!.ok ? "passed" : "failed"}>{checkLine}</span>
	{/if}
	{#if baselines.length}
		<div class="flex flex-wrap justify-end gap-x-[10px] gap-y-[2px] text-small" data-criteria-baseline>
			{#each baselines as b (b.repo)}
				<span title={`Open criteria were compared against the test baseline of ${b.repo} at ${b.branch}@${b.sha}`}>
					{baselines.length > 1 ? `${b.repo} · ` : ""}baseline {b.branch}@{b.sha.slice(0, 7)} · {b.count} failing
				</span>
			{/each}
		</div>
	{/if}
</div>
