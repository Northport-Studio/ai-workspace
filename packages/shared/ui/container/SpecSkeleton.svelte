<script lang="ts">
	import Spinner from "../Spinner.svelte";

	interface Props {
		title?: string;
		/** What the agent is doing right now, e.g. "Reading apps/web/src/app.css". Without it only the title and the bars show. */
		line?: string | null;
		/** The last few steps it finished, oldest first. */
		steps?: string[];
	}

	let { title = "Writing spec.md…", line = null, steps = [] }: Props = $props();
</script>

<div class="mt-[10px] flex flex-col gap-[10px] text-ink" role="status">
	<span class="text-[20px] font-semibold">{title}</span>
	{#if line || steps.length > 0}
		<ul class="m-0 flex list-none flex-col gap-[5px] p-0 font-mono text-[12px] leading-[1.45]" data-spec-activity>
			{#each steps as step, i (i)}
				<li class="flex min-w-0 items-center gap-[8px] text-ink-4"><span class="w-[13px] flex-none text-center" aria-hidden="true">✓</span><span class="min-w-0 truncate" title={step}>{step}</span></li>
			{/each}
			{#if line}
				<li class="flex min-w-0 items-center gap-[8px] text-ink-2" data-spec-activity-line><span class="grid w-[13px] flex-none place-items-center"><Spinner size={9} /></span><span class="min-w-0 truncate" title={line}>{line}</span></li>
			{/if}
		</ul>
	{/if}
	<span class="h-[11px] w-[90%] rounded-[4px] bg-paper-fill"></span>
	<span class="h-[11px] w-[70%] rounded-[4px] bg-paper-fill"></span>
</div>
