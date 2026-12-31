<script lang="ts">
	/* Where a research doc comes from, as seen here: "Northport", "From Driftwood", "Shared · 2 projects", "Lantern only". */
	import { Icon } from "@yard/shared/ui";
	import type { ScopeChip } from "./research.ts";

	let { chip }: { chip: ScopeChip } = $props();
</script>

<span class="p-chip scope" class:org={chip.tone === "org"} data-scope-chip>
	<Icon name={chip.icon} class="p-i" />
	<span class="p-chip-title">{chip.label}</span>
</span>

<style>
	.scope {
		height: 18px;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.scope.org {
		background: var(--accent-soft);
		color: var(--accent-text);
		--_t: var(--accent-text);
	}
</style>
