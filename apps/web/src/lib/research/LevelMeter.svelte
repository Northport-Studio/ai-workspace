<script lang="ts">
	/* A five-step meter with its word: relevance ("Core") or confidence ("High"). */
	let { level, label, tone = "accent" }: { level: number; label: string; tone?: "accent" | "success" } = $props();
</script>

<span class="level" data-level={level}>
	<span class="p-meter steps {tone}" aria-hidden="true">
		{#each [1, 2, 3, 4, 5] as step (step)}<span class:on={step <= level}></span>{/each}
	</span>{label}
</span>

<style>
	.level {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: var(--text-sm);
		color: var(--text-2);
		white-space: nowrap;
	}
	.steps {
		width: 44px;
		height: 5px;
	}
	.steps > .on {
		background: var(--accent);
	}
	.steps.success > .on {
		background: var(--success);
	}
</style>
