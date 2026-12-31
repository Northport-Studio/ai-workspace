<script lang="ts">
	/* A research doc's category with its colour dot; the top of the path unless `full`. */
	import { categoryHue, topOf } from "./research.ts";

	let { category, full = false, href }: { category: string; full?: boolean; href?: string } = $props();
	const label = $derived(full ? category.split("/").map((p) => p.trim()).join(" / ") : topOf(category));
</script>

<svelte:element this={href ? "a" : "span"} {href} class="p-chip cat" data-category={category}>
	<span class="p-dot-c p-hue{categoryHue(category)}"></span>
	<span class="p-chip-title">{label}</span>
</svelte:element>

<style>
	.cat {
		height: 18px;
		gap: 6px;
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--line);
		color: var(--text-2);
	}
	.cat > .p-dot-c {
		width: 7px;
		height: 7px;
	}
</style>
