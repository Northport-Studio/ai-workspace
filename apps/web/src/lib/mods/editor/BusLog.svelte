<script lang="ts">
	/*
	 * The mod editor's "Bus" (prototype "mod-editor"): the events the mod's files say it runs on, then what the mod did
	 * while this page is open (its events from the hub), newest last, in a log.
	 */
	import type { DeclaredEvent } from "./workbench.ts";
	import type { BusLine } from "./mod-workbench.svelte.ts";

	interface Props {
		declared: DeclaredEvent[];
		log: BusLine[];
	}

	let { declared, log }: Props = $props();
</script>

<section class="flex flex-col gap-1.5" aria-label="Bus" data-mod-bus>
	<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Bus</h2>
	<div class="flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-card border border-line bg-bg-subtle p-3 font-mono text-(length:--text-sm)/(--lh)" role="log" aria-live="polite">
		{#each declared as d (d.event + d.runs)}
			<div class="min-w-0 truncate" data-mod-bus-declared><span class="text-(--text-2)">on</span> <span class="text-accent-text">{d.event}</span> → {d.runs}</div>
		{/each}
		{#each log as line, i (i)}
			<div class="min-w-0 truncate" title={line.text} data-mod-bus-line><span class="text-(--text-2)">{line.at}</span> <span class="text-accent-text">{line.event}</span> {line.text}</div>
		{/each}
		{#if !declared.length && !log.length}
			<span class="font-sans text-(--text-2)">It listens to no events. What it does while this page is open shows here.</span>
		{:else if !log.length}
			<span class="font-sans text-(--text-2)">Nothing yet while this page is open.</span>
		{/if}
	</div>
</section>
