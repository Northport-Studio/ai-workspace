<script lang="ts">
	// The live demos arrive with the demo registry; until then a demo fence cannot pass the loader.
	let { id }: { id: string } = $props();
</script>

<figure class="demo" data-demo={id}></figure>
