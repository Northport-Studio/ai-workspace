<script lang="ts">
	// The item's Changes tab (W15): comments on diff lines with Send to agent, and the conflict flow, on stand-ins.
	import ChangesTab from "#lib/items/ChangesTab.svelte";
	import { demoItemChanges } from "../items-changes-demo.svelte.ts";

	let { view = "comments", phone = false }: { view?: "comments" | "conflicts" | "conflict"; phone?: boolean } = $props();

	const changes = $derived(demoItemChanges(view));
</script>

<div class="frame" class:phone data-items-changes-story={view}>
	<ChangesTab {changes} {phone} />
</div>

<style>
	.frame {
		display: flex;
		flex-direction: column;
		width: 800px;
		min-width: 0;
		height: 640px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--bg);
	}
	.frame.phone {
		width: 390px;
	}
</style>
