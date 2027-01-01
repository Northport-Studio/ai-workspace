<script lang="ts">
	/*
	 * Drag-to-link (F49) mid-drag: two files carried over an item's link zone (the ring and its hint), or over the
	 * item itself (refused), or the Mod+L "Link to…" picker. The drag state is set by hand; nothing is sent.
	 */
	import { DropTarget, Icon } from "@yard/shared/ui";
	import DragLayer from "#lib/shell/DragLayer.svelte";
	import { DragLink } from "#lib/links/drag-link.svelte.ts";

	let p: { phase?: string } = $props();

	const drag = new DragLink({ create: async () => ({ id: "lnk_1" }), remove: async () => {} }, { push: () => {} });
	drag.setSubject({
		workspace: "ws_1",
		key: "item:SHED-41",
		title: "SHED-41 Fix the shed door hinge",
		candidates: () => [
			{ key: "doc:plan", title: "Shed build plan", label: "Doc", icon: "file-text", group: "Docs" },
			{ key: "file:budget", title: "budget.csv", label: "File", icon: "file", group: "Files" },
			{ key: "item:SHED-12", title: "SHED-12 Order cedar boards", label: "Item", icon: "circle-dot", group: "Items" },
		],
	});

	// ui-state: the zone's box in the frame, which the ring is drawn over.
	let zone = $state<HTMLElement>();
	$effect(() => {
		const phase = p.phase ?? "over";
		drag.picking = phase === "picker";
		if (!zone || phase === "picker") {
			drag.over = null;
			drag.ghost = null;
			return;
		}
		const r = zone.getBoundingClientRect();
		const box = zone.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
		const rect = { left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height };
		drag.over = { kind: "link", targetId: "item:SHED-41", label: "SHED-41", rect, refusal: phase === "refused" ? "SHED-41 cannot link to itself" : undefined };
		drag.ghost = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.68, label: phase === "refused" ? "SHED-41" : "door-hinge.md", count: phase === "refused" ? 1 : 2 };
	});
</script>

<div class="frame">
	<div class="files">
		<div class="p-row"><Icon name="file-text" class="p-i" />door-hinge.md</div>
		<div class="p-row"><Icon name="file-text" class="p-i" />hinge-photo.jpg</div>
	</div>
	<div bind:this={zone} class="target">
		<DropTarget label="SHED-41" state={p.phase === "picker" ? "idle" : "armed"} kind="link" target="item:SHED-41">
			<div class="item"><Icon name="circle-dot" class="p-i" /><b>SHED-41</b> Fix the shed door hinge</div>
		</DropTarget>
	</div>
	<DragLayer {drag} contained />
</div>

<style>
	.frame {
		position: relative;
		display: grid;
		grid-template-columns: 200px 1fr;
		gap: var(--s4);
		width: 640px;
		min-height: 260px;
		padding: var(--s4);
	}
	.item {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s4);
	}
	.p-row {
		gap: var(--s2);
	}
</style>
