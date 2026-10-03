<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { LinkBlock } from "@yard/shared/ui";
	import { displayUrl, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"link">;
	}

	let { canvas, block }: Props = $props();

	const web = $derived(block.view === "web");
	const frame = $derived<{ src?: string; notice?: string }>(web ? canvas.frameOf(block) : {});
</script>

<!-- Double-click opens the address in a new tab, or a page shown in the block larger beside the canvas (see `CanvasState.activate`). -->
<LinkBlock
	title={block.title}
	url={displayUrl(block.url)}
	site={block.site}
	description={block.description}
	image={block.image}
	loading={canvas.previewing.has(block.id)}
	view={web ? "web" : "card"}
	src={frame.src}
	notice={frame.notice}
	interactive={web && canvas.webInteractive(block)}
	onopen={() => canvas.openLink(block.url)}
/>
