<script lang="ts">
	import { AttachPicker, Button, type AttachItem } from "@yard/shared/ui";
	/** `open` is driven by the controls panel's "Open" action; picking or Escape closes it again. */
	let { open = false, empty = false, error = false }: { open?: boolean; empty?: boolean; error?: boolean } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	const items: AttachItem[] = [
		{ key: "doc:doc_1", title: "Checkout redesign", label: "Doc", icon: "file-text", group: "Docs" },
		{ key: "doc:doc_2", title: "Pricing notes", label: "Doc", icon: "file-text", group: "Docs" },
		{ key: "task:tsk_1", title: "Ship the checkout page", label: "Task", icon: "circle-check", group: "Tasks" },
		{ key: "cycle:cyc_1", title: "Cycle 14", label: "Cycle", icon: "refresh-cw", group: "Cycles" },
		{ key: "repo:r1", title: "web", label: "Repo", icon: "book-marked", group: "Repos" },
	];
	let attached = $state<string[]>(["doc:doc_2"]);
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Attach…</Button>
{#if shown}
	<AttachPicker
		items={empty ? [] : items}
		target="Ship the checkout page"
		{attached}
		error={error ? "It could not be attached." : null}
		onpick={(item) => {
			attached = [...attached, item.key];
			shown = false;
		}}
		onclose={() => (shown = false)}
	/>
{/if}
