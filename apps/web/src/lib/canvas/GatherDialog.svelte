<script lang="ts">
	import { DialogHeader, Modal, Picker, referenceRows } from "@yard/shared/ui";
	import type { CanvasState } from "./canvas.svelte.ts";
	import { gatherOptions } from "./gather.ts";

	interface Props {
		canvas: CanvasState;
	}

	let { canvas }: Props = $props();

	let query = $state(""); // ui-state: the search field's text
	let active = $state<string | null>(null); // ui-state: the row highlighted by the keyboard

	const linked = $derived(canvas.linkedItemIds);
	const items = $derived(gatherOptions(canvas.libraryBlocks, (block) => canvas.libraryTitle(block), linked, query));
	// The first match is highlighted until the person points at another.
	const activeId = $derived(active && items.some((item) => item.id === active) ? active : (items[0]?.id ?? null));

	function close() {
		canvas.gatherOpen = false;
		canvas.addAt = null;
	}

	function pick(id: string) {
		// Already here: shown, not linked twice.
		const there = canvas.blocks.find((block) => block.type === "mirror" && block.source.block === id && canvas.isLinkedItem(block));
		const at = canvas.addAt ?? undefined;
		close();
		if (there) canvas.focusBlock(there.id);
		else canvas.linkItems([id], at);
	}
</script>

<Modal width={520} label="Add from the workspace" onclose={close} data-gather-dialog="">
	<DialogHeader title="Add from the workspace" description="Link what the workspace already has. It stays where it is, and shows on this canvas too." />
	<Picker
		inline
		search
		focusSearch
		label="Matches"
		items={referenceRows(items)}
		{query}
		{activeId}
		loading={!canvas.libraryReady}
		placeholder="Search uploads, notes, links and prototypes"
		empty={query.trim() ? `Nothing matches “${query.trim()}”.` : "Nothing in the workspace yet. Upload files or write a note, here or in a doc."}
		onquery={(value) => (query = value)}
		onactive={(id) => (active = id)}
		onchange={pick}
		onclose={close}
		data={{ "data-reference-picker": "" }}
	/>
</Modal>
