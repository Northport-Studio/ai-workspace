<script lang="ts" module>
	export interface TestSummaryFailure {
		name: string;
		file?: string;
	}
</script>

<script lang="ts">
	// How a run's tests went (Pane `.p-tests`, W11, W43): the counts in words, a bar of pass / fail / skip, and the
	// failing tests by name. Never colour alone: each part of the bar is counted in the line above it.
	import Icon from "../Icon.svelte";

	interface Props {
		passed: number;
		failed: number;
		skipped?: number;
		/** The command that ran them. */
		command?: string;
		failures?: TestSummaryFailure[];
		/** At most this many failures listed; the rest are counted. */
		max?: number;
		class?: string;
	}

	let { passed, failed, skipped = 0, command, failures = [], max = 5, class: klass = "" }: Props = $props();

	const total = $derived(passed + failed + skipped);
	const pct = (n: number) => (total ? `${(n / total) * 100}%` : "0");
	const shown = $derived(failures.slice(0, max));
</script>

<div class={["p-tests", klass]} data-tests="{passed}/{failed}">
	<div class="p-tests-sum">
		<Icon name={failed ? "circle-x" : "circle-check"} class="p-i sm {failed ? 'p-danger' : 'p-success'}" />
		<span><b>{passed}</b> passed</span>
		{#if failed}<span><b>{failed}</b> failed</span>{/if}
		{#if skipped}<span class="p-c3">{skipped} skipped</span>{/if}
		{#if command}<span class="p-mono p-c3 truncate">{command}</span>{/if}
	</div>
	{#if total}
		<div class="p-tests-bar" role="img" aria-label="{passed} passed, {failed} failed, {skipped} skipped">
			{#if passed}<span class="pass" style:width={pct(passed)}></span>{/if}
			{#if failed}<span class="fail" style:width={pct(failed)}></span>{/if}
			{#if skipped}<span class="skip" style:width={pct(skipped)}></span>{/if}
		</div>
	{/if}
	{#each shown as f, i (i)}
		<div class="p-test-row fail">
			<Icon name="circle-x" class="p-i" />
			<span class="p-mono">{f.name}</span>
			{#if f.file}<span class="p-c3 truncate">{f.file}</span>{/if}
		</div>
	{/each}
	{#if failures.length > shown.length}<div class="p-c3">and {failures.length - shown.length} more</div>{/if}
</div>

<style>
	.p-tests-sum :global(.p-danger) {
		color: var(--danger);
	}
	.p-tests-sum :global(.p-success) {
		color: var(--success);
	}
</style>
