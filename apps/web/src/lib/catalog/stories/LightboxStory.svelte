<script lang="ts">
	import { Button, ImageLightbox, type LightboxImage } from "@yard/shared/ui";
	let { open = false, start = 0, canReference = true }: { open?: boolean; start?: number; canReference?: boolean } = $props();
	const images: LightboxImage[] = [
		{ src: "/og.png", name: "today.png", location: "~/atlas-bulk/prototypes/bulk-select/round-1/shots" },
		{ src: "/marketing/board-light.png", name: "bulk-bar.png", location: "~/atlas-bulk/prototypes/bulk-select/round-1/shots", referenced: true },
	];
	let at = $state(-1);
	let comment = $state("");
	let note = $state("");
	$effect(() => {
		at = open ? Math.min(Number(start), images.length - 1) : at;
	});
</script>

<Button variant="secondary" onclick={() => ((at = Number(start)), (note = ""))}>Open the lightbox</Button>
{#if at >= 0}
	<ImageLightbox
		{images}
		index={at}
		{comment}
		{note}
		onindex={(i) => (at = i)}
		onclose={() => (at = -1)}
		onreference={canReference ? () => (note = "Attached to your message.") : undefined}
		oncommentinput={(v) => (comment = v)}
		oncomment={() => ((comment = ""), (note = "Comment added to your message."))}
	/>
{/if}
