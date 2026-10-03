<script lang="ts">
	interface Props {
		x: number;
		y: number;
		width: number;
		height: number;
	}

	let { x, y, width, height }: Props = $props();
</script>

<div
	class="pointer-events-none absolute rounded-[3px] border border-accent bg-accent/10"
	style="left:{x}px;top:{y}px;width:{width}px;height:{height}px"
	aria-hidden="true"
></div>
