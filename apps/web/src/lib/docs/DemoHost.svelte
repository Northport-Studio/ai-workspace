<script lang="ts">
	import { DEMOS } from "./demos/index.ts";

	let { id }: { id: string } = $props();

	// docs.ts refuses unknown ids at build time, so every id here has a demo.
	const demo = $derived(DEMOS[id]!);
	const demoProps = $derived(demo.props?.() ?? {});
</script>

<figure class="demo m-0" data-demo={id} aria-label={demo.title}>
	<demo.component {...demoProps} />
</figure>
