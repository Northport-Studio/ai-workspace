<script lang="ts">
	/*
	 * The mod editor's bus log (prototype "mod-editor"), the body of its bottom panel: the events the mod's files say it
	 * runs on, then what the mod did while this page is open (its events from the hub), newest last.
	 */
	import type { DeclaredEvent } from "./workbench.ts";
	import type { BusLine } from "./mod-workbench.svelte.ts";

	interface Props {
		declared: DeclaredEvent[];
		log: BusLine[];
	}

	let { declared, log }: Props = $props();
</script>

<div class="bus p-mono" role="log" aria-live="polite" aria-label="Bus" data-mod-bus>
	{#each declared as d (d.event + d.runs)}
		<div class="line" data-mod-bus-declared><span class="p-c3">on</span> <span class="ev">{d.event}</span> → {d.runs}</div>
	{/each}
	{#each log as line, i (i)}
		<div class="line" title={line.text} data-mod-bus-line><span class="p-c3">{line.at}</span> <span class="ev">{line.event}</span> {line.text}</div>
	{/each}
	{#if !declared.length && !log.length}
		<span class="p-c3 hint">It listens to no events. What it does while this page is open shows here.</span>
	{:else if !log.length}
		<span class="p-c3 hint">Nothing yet while this page is open.</span>
	{/if}
</div>

<style>
	.bus {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 12px;
		font-size: var(--text-sm);
		min-width: 0;
	}
	.line {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ev {
		color: var(--accent-text);
	}
	.hint {
		font-family: var(--font-ui);
	}
</style>
