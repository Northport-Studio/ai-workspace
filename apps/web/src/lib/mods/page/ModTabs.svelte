<script lang="ts">
	/*
	 * The mod page's tab row: Overview, Set up (when the mod asks for anything), How it runs, … mod.json, each with its
	 * count where there is one (`1 new`, `2 of 4`, `14 failed`). The tab shown is the page's `?tab=`.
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
		if (!step) return;
		event.preventDefault();
		const next = tabs[(i + step + tabs.length) % tabs.length]!;
		onchange(next);
		document.getElementById(`mod-tab-${next}`)?.focus();
	}
</script>

<div class="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1" role="tablist" aria-label="Mod">
	{#each tabs as t, i (t)}
		{@const count = counts[t]}
		<button
			type="button"
			role="tab"
			id={`mod-tab-${t}`}
			aria-selected={tab === t}
			aria-controls="mod-tab-panel"
			tabindex={tab === t ? 0 : -1}
			data-mod-tab={t}
			class={["-mb-px flex flex-none items-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2 text-(length:--text-sm)/(--lh)", tab === t ? "border-accent font-semibold text-fg" : "border-transparent text-(--text-2) hover:text-fg"]}
			onclick={() => onchange(t)}
			onkeydown={(e) => key(e, i)}
		>
			{TAB_LABEL[t]}
			{#if count}<span class={["font-normal", count.warn ? "text-danger-text" : "text-(--text-2)"]}>{count.text}</span>{/if}
		</button>
	{/each}
</div>
