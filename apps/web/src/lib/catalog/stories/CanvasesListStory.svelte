<script lang="ts">
	/* Fixtures for the Canvas app's list (A53): the main canvas and the canvases made in a project. */
	import CanvasesList from "#lib/canvas/CanvasesList.svelte";
	import type { CanvasEntry } from "#lib/canvas/canvas-page.svelte.ts";

	let { state = "list" }: { state?: string } = $props();

	const entries: CanvasEntry[] = [
		{ key: "main", name: "Main canvas", readOnly: false, by: null },
		{ key: "sh_1", name: "Launch plan", readOnly: false, by: "Ana" },
		{ key: "sh_2", name: "Research wall", readOnly: false, by: "Lee" },
		{ key: "sh_3", name: "Q1 review", readOnly: true, by: "Sam" },
	];
</script>

<div class="frame">
	<CanvasesList entries={state === "loading" ? entries.slice(0, 1) : entries} href={(e) => `#${e.key}`} current="sh_1" loading={state === "loading"} />
</div>

<style>
	.frame {
		padding: 16px;
		width: 600px;
	}
</style>
