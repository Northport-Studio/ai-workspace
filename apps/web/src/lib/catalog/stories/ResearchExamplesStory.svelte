<script lang="ts">
	/*
	 * Demo of the Research example viewer (wave 17): the doc's examples on the left, the stage, the inspector. The 3D
	 * scene is made in code (boxes and 64 lights, Forward+ against Deferred), the web example is two HUD pages in
	 * locked frames; every file is inline, nothing is fetched or saved. Wave 20 adds one example per kind of file: a
	 * CSV table, a JSON tree, a notebook, an SVG picture, an STL model, a playground that reports measurements, and a
	 * format Yard has no viewer for.
	 */
	import ExampleViewer from "#lib/research/examples/ExampleViewer.svelte";
	import { BUILDERS, FORMAT_EXAMPLES, MATERIAL_EXAMPLE, SCENE_EXAMPLE, SHADER_EXAMPLE, WEB_EXAMPLE } from "./ResearchExamplesData.ts";

	let { open = "exm_lights", phone = false }: { open?: string; phone?: boolean } = $props();

	let current = $state(""); // ui-state: the demo's open example
	let note = $state("nothing yet"); // ui-state: the demo's last action
	$effect(() => {
		current = open;
	});
</script>

<div class={["demo", phone && "phone"]}>
	<ExampleViewer
		examples={[SCENE_EXAMPLE, WEB_EXAMPLE, ...FORMAT_EXAMPLES]}
		library={[SHADER_EXAMPLE, MATERIAL_EXAMPLE]}
		{current}
		onselect={(id) => (current = id)}
		builders={BUILDERS}
		onask={() => (note = "asked an agent for an example")}
		fileHref={(path) => `#${path}`}
		filesHref={() => "#files"}
		{phone}
	/>
</div>
<p class="p-c3 p-sm">Last action: {note}</p>

<style>
	.demo {
		height: 760px;
		border-radius: var(--r-3);
		box-shadow: inset 0 0 0 1px var(--line);
		overflow: hidden;
	}
	.demo.phone {
		width: 390px;
		height: 760px;
	}
</style>
