<script lang="ts">
	/*
	 * Windows 98 desktop: icons down the left edge of the main column and Clippy at the bottom right.
	 * My Computer opens the workspace home; the Recycle Bin takes a doc dropped on it and asks the app's own
	 * "Delete doc?" before anything is deleted. Both exist only while this theme is shown.
	 */
	import { acceptedBy, baseType, dragCarries, dropTargetOf, readDrop, registerDropTarget } from "@yard/shared/ui";
	import { onDestroy } from "svelte";
	import type { ThemeActions } from "../registry.ts";

	let { actions }: { actions: ThemeActions } = $props();

	const KIND = "recycle-bin";
	const off = registerDropTarget({
		kind: KIND,
		accepts: (item) => (baseType(item.type) === "doc" ? true : { reason: "Only docs can be thrown away" }),
		quick: (items) => {
			// The app's own confirm follows; nothing is deleted here.
			for (const item of items) actions.deleteDoc(item.id);
		},
	});
	onDestroy(off);

	let over = $state(false);

	function dragover(event: DragEvent) {
		if (!dragCarries(event.dataTransfer?.types)) return;
		event.preventDefault();
		over = true;
	}

	function drop(event: DragEvent) {
		event.preventDefault();
		over = false;
		const taken = acceptedBy(KIND, "bin", readDrop(event.dataTransfer));
		if (taken.items.length) void dropTargetOf(KIND)?.quick(taken.items, { targetId: "bin" });
	}
</script>

<div class="decor-win98-desk">
	<button type="button" class="decor-icon" data-decor-action="my-computer" onclick={actions.home}><span class="decor-glyph">🖥️</span><span class="decor-name">My Computer</span></button>
	<div class={["decor-icon", over && "is-over"]} role="button" tabindex="-1" aria-label="Recycle Bin: drop a doc here to delete it" data-decor-drop="recycle-bin" ondragover={dragover} ondragleave={() => (over = false)} ondrop={drop}>
		<span class="decor-glyph">🗑️</span><span class="decor-name">Recycle Bin</span>
	</div>
	<div class="decor-icon decor-inert"><span class="decor-glyph">🌐</span><span class="decor-name">Internet Explorer</span></div>
</div>
<div class="decor-win98-clippy">
	<div class="decor-bubble">It looks like you're writing a spec!<br />Would you like help?<span>Get help with writing the spec</span><span>Just type the spec without help</span></div>
	<div class="decor-clip">📎</div>
</div>
