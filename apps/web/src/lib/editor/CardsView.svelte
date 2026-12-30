<script lang="ts">
	/* The head of a Cards block in a doc: how many it holds, and that it wraps and reorders. The cards are the editor's own nodes, under it. */
	import { Icon } from "@yard/shared/ui";

	interface Props {
		count: number;
	}

	let { count }: Props = $props();
</script>

<span class="flex select-none items-center gap-2 px-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-cards-head>
	<Icon name="layout-grid" size={14} />Cards · {count}<span class="flex-1"></span>{count ? "wraps, drag to reorder" : "drag blocks or files here, or select and paste"}
</span>
