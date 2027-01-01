<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { SpecBlock } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"spec">;
		/** Drawn to be picked from (a dialog's copy of the board): nothing on it can be pressed. */
		preview?: boolean;
	}

	let { canvas, block, preview = false }: Props = $props();

	const specs = $derived(canvas.specs);
	const view = $derived(specs.view(block));
	const canEdit = $derived(!canvas.readOnly && !preview && !!canvas.host.writeSpec);

	// ── A connector dragged out of the block ────────────────────────────
	let handle = $state<HTMLButtonElement>(); // ui-state: the handle's element
	/** The pointer in canvas coordinates. */
	function at(event: PointerEvent) {
		const area = handle?.closest<HTMLElement>("[data-canvas-area]")?.getBoundingClientRect();
		return canvas.toCanvas({ x: event.clientX - (area?.left ?? 0), y: event.clientY - (area?.top ?? 0) });
	}
	function down(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		handle?.setPointerCapture(event.pointerId);
		specs.dragFrom(block.id, at(event));
	}
	function move(event: PointerEvent) {
		if (specs.drag?.from === block.id) specs.dragTo(at(event));
	}
	function up(event: PointerEvent, commit: boolean) {
		if (specs.drag?.from !== block.id) return;
		if (commit) specs.dragTo(at(event));
		specs.dragEnd(commit);
	}
</script>

<div class="relative h-full">
	<SpecBlock
		title={view.title}
		paragraph={view.paragraph}
		image={view.image}
		counts={view.counts}
		project={view.project ? { label: view.project.label, tone: view.project.tone } : null}
		loading={view.loading}
		error={view.error}
		{canEdit}
		onopen={preview ? undefined : () => canvas.expand(block.id)}
		onwrite={() => canvas.host.writeSpec?.(block, specs.linksOf(block.id))}
		onproject={() => view.project && canvas.host.openContainer(view.project.id, view.project.slug)}
	/>
	{#if !canvas.readOnly && !preview}
		<!-- Drag from here to a block the spec is about: it is linked by a thin line. Above the frame's resize strip along this edge. -->
		<button
			bind:this={handle}
			type="button"
			class="absolute -right-[7px] top-[46px] z-[9] grid size-[14px] cursor-crosshair touch-none place-items-center rounded-full border border-line-strong bg-(--panel) p-0 hover:border-accent focus-visible:border-accent"
			aria-label="Link a block: drag to it, or press to pick one on the board"
			title="Drag to a block to link it to this spec"
			data-nodrag
			data-spec-connector
			onpointerdown={down}
			onpointermove={move}
			onpointerup={(event) => up(event, true)}
			onpointercancel={(event) => up(event, false)}
			onkeydown={(event) => {
				// With the keyboard: the spec opens and waits for a block to be picked.
				if (event.key !== "Enter" && event.key !== " ") return;
				event.preventDefault();
				canvas.expand(block.id);
				specs.linkingFor = block.id;
			}}
		>
			<span class="size-[4px] rounded-full bg-(--text-2)" aria-hidden="true"></span>
		</button>
	{/if}
</div>
