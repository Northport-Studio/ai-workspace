<script lang="ts">
	/* When a research doc was last checked: a green, amber or red dot and "3 weeks ago" (red text once stale). */
	import type { Freshness } from "./research.ts";

	let { fresh, label }: { fresh: Freshness; label?: string } = $props();
</script>

<span class="fresh {fresh.tone}" data-fresh={fresh.tone} title={fresh.stale ? "Needs a refresh" : undefined}>
	<span class="dot" aria-hidden="true"></span>{label ?? fresh.label}
</span>

<style>
	.fresh {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--success);
		flex: none;
	}
	.warn .dot {
		background: var(--warning);
	}
	.danger .dot {
		background: var(--danger);
	}
	.danger {
		color: var(--danger-text);
	}
</style>
