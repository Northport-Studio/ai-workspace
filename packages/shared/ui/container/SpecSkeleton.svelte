<script lang="ts">
	import Icon from "../Icon.svelte";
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

<div class="mt-2.5 flex flex-col gap-2.5 text-fg" role="status">
	<span class="text-h3 font-semibold">{title}</span>
	{#if line || steps.length > 0}
		<ul class="m-0 flex list-none flex-col gap-1 p-0 font-mono text-(length:--text-sm)/(--lh)" data-spec-activity>
			{#each steps as step, i (i)}
				<li class="flex min-w-0 items-center gap-2 text-(--text-2)"><span class="grid w-4 flex-none place-items-center text-ok-text"><Icon name="check" size={14} label="Done" /></span><span class="min-w-0 truncate" title={step}>{step}</span></li>
			{/each}
			{#if line}
				<li class="flex min-w-0 items-center gap-2 text-fg" data-spec-activity-line><span class="grid w-4 flex-none place-items-center"><Spinner size={10} /></span><span class="min-w-0 truncate" title={line}>{line}</span></li>
			{/if}
		</ul>
	{/if}
	<span class="h-3 w-[90%] rounded-(--r-2) bg-(--hover)"></span>
	<span class="h-3 w-[70%] rounded-(--r-2) bg-(--hover)"></span>
</div>
