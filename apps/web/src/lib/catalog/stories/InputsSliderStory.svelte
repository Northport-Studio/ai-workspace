<script lang="ts">
	import { Slider } from "@yard/shared/ui";

	let { value = 40, step = 5, percent = true, ticks = true, disabled = false }: { value?: number; step?: number; percent?: boolean; ticks?: boolean; disabled?: boolean } = $props();

	// ui-state: the value dragged to in the story; a changed arg starts it over.
	let moved = $state<number | null>(null);
	// ui-state: the last value let go of, shown under the slider.
	let committed = $state<number | null>(null);
</script>

<Slider label="Opacity" value={moved ?? value} {step} format={percent ? (v) => `${v}%` : undefined} ticks={ticks ? ["0", "50", "100"] : undefined} {disabled} onchange={(v) => (moved = v)} oncommit={(v) => (committed = v)} />
<p class="last">Committed: {committed ?? "—"}</p>

<style>
	.last {
		margin-top: var(--s2);
		font-size: var(--text-sm);
		color: var(--text-3);
	}
</style>
