<script lang="ts">
	/*
	 * The mod page's tab row, as Pane's tabs (`.p-tabs > .p-tab`): Overview, Set up (when the mod asks for anything),
	 * How it runs, … mod.json, each with its count where there is one (`1 new`, `2 of 4`, `14 failed`). The tab shown is
	 * the page's `?tab=`. Drawn here rather than with TabBar so each tab keeps its id and `data-mod-tab` hook.
	 */
	import { TAB_LABEL, type ModTab } from "./mod-page.ts";

	interface Props {
		tabs: ModTab[];
		tab: ModTab;
		/** The small words after a tab's name; a warning tone for one that needs a look. */
		counts: Partial<Record<ModTab, { text: string; warn?: boolean }>>;
		onchange: (tab: ModTab) => void;
	}
	let { tabs, tab, counts, onchange }: Props = $props();

	function key(event: KeyboardEvent, i: number) {
		const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		const to = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : step ? (i + step + tabs.length) % tabs.length : -1;
		if (to < 0) return;
		event.preventDefault();
		const next = tabs[to]!;
		onchange(next);
		document.getElementById(`mod-tab-${next}`)?.focus();
	}
</script>

<div class="p-tabs mod-tabs" role="tablist" aria-label="Mod">
	{#each tabs as t, i (t)}
		{@const count = counts[t]}
		<button type="button" class="p-tab" role="tab" id={`mod-tab-${t}`} aria-selected={tab === t} aria-controls="mod-tab-panel" tabindex={tab === t ? 0 : -1} data-mod-tab={t} onclick={() => onchange(t)} onkeydown={(e) => key(e, i)}>
			{TAB_LABEL[t]}
			{#if count}<span class={["p-count", count.warn && "mod-count-warn"]}>{count.text}</span>{/if}
		</button>
	{/each}
</div>

<style>
	.mod-tabs {
		overflow-x: auto;
		padding: 0 var(--s3);
	}
	.mod-tabs .p-tab {
		flex: none;
		white-space: nowrap;
	}
	.mod-count-warn {
		background: var(--danger-soft);
		color: var(--danger-text);
	}
</style>
