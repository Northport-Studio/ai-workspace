<script lang="ts">
	import { Button, ImageGallery } from "@yard/shared/ui";
	import { PICTURE } from "./MessageFilesData.ts";
	let { count = 6 }: { count?: number } = $props();
	const images = $derived(Array.from({ length: count }, (_, i) => ({ path: `uploads/shot-${i + 1}.png`, src: PICTURE, name: `shot-${i + 1}.png`, href: "#open" })));
</script>

<div class="max-w-[460px]">
	<ImageGallery {images}>
		{#snippet use()}<Button variant="ghost" size="xs">Use all in…</Button>{/snippet}
	</ImageGallery>
</div>
