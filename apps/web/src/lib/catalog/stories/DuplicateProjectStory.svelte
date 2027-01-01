<script lang="ts">
	import DuplicateProjectDialog from "#lib/projects/DuplicateProjectDialog.svelte";
	import { DuplicateProject } from "#lib/projects/duplicate.svelte.ts";

	/* Duplicate project (W10) drawn from fixtures: Duplicate makes nothing. */
	let { items = false, key = "" }: { items?: boolean; key?: string } = $props();

	function system() {
		const flow = new DuplicateProject({ id: "p1", name: "Ferry", key: "FERRY" }, { duplicate: () => new Promise(() => {}) });
		flow.setItems(items);
		if (key) flow.setKey(key);
		return flow;
	}

	const flow = $derived(system());
	const noop = () => {};
</script>

<div class="frame" data-duplicate-project-story>
	<DuplicateProjectDialog {flow} onduplicate={noop} onclose={noop} />
</div>

<style>
	.frame {
		min-height: 100%;
	}
</style>
