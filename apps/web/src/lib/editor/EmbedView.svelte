<script lang="ts">
	/* One block placed in a doc: the whole block (full width), or a card of a Cards block. Mounted by `page-views.svelte.ts`. */
	import { DocEmbed, type DocEmbedData } from "@yard/shared/ui";

	interface Props {
		data: DocEmbedData;
		size: "card" | "full";
		onopen?: () => void;
		ondropscreen?: (screenId: string) => void;
		collapsed?: boolean;
		ontoggle?: (collapsed: boolean) => void;
	}

	let { data, size, onopen, ondropscreen, collapsed, ontoggle }: Props = $props();
</script>

<DocEmbed {data} {size} {onopen} {ondropscreen} {collapsed} {ontoggle} />
