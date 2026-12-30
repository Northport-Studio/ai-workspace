<script lang="ts">
	// The dark sheet: a ranked page in `.p-dark` beside `.p-light`. Every other section shows both themes side by
	// side under `?section=<id>` (the default there); F22 adds every component sheet here.
	import Hierarchy from "./Hierarchy.svelte";

	const THEMES = [
		["p-light", "Light"],
		["p-dark", "Dark"],
	] as const;
</script>

<div class="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-2" data-dark-sheet>
	{#each THEMES as [klass, label] (klass)}
		<div class="{klass} flex min-w-0 flex-col gap-6 rounded-panel border border-line bg-bg p-4 text-fg" data-theme-copy={klass === "p-dark" ? "dark" : "light"} aria-hidden={klass === "p-dark" ? "true" : undefined}>
			<span class="text-small font-medium text-fg-muted">{label}</span>
			<Hierarchy />
		</div>
	{/each}
</div>
