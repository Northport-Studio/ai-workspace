<script lang="ts">
	/*
	 * "Made by this project": the prototypes the project's agent made, each with the same gallery and review as on a
	 * board. They are blocks of the project's own document and stay in the project.
	 *
	 * Mount it under the section's heading, with the project's canvas state:
	 *   <ProjectPrototypes canvas={view.canvas} oncount={(n) => …} />
	 * `linked` also lists the prototypes that were linked into the project from a board (its context).
	 */
	import { untrack } from "svelte";
	import { Modal } from "@yard/shared/ui";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import Prototype from "./blocks/Prototype.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import PrototypeReviewHost from "./PrototypeReviewHost.svelte";

	interface Props {
		/** The project's canvas state (`ctr:<workspace>:<slug>`). */
		canvas: CanvasState;
		/** Also the prototypes linked from a board, not only the ones made here. */
		linked?: boolean;
		/** How many are listed, whenever that changes: for the section's count. */
		oncount?: (count: number) => void;
	}

	let { canvas, linked = false, oncount }: Props = $props();

	const blocks = $derived(canvas.prototypes.list.filter((block) => linked || !block.origin));
	const opened = $derived(canvas.prototypes.opened);
	$effect(() => {
		const count = blocks.length;
		untrack(() => oncount?.(count));
	});
</script>

{#if blocks.length}
	<ul class="m-0 grid min-w-0 list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2" data-project-prototypes={blocks.length}>
		{#each blocks as block (block.id)}
			<li class="min-w-0" data-project-prototype={block.id}><Prototype {canvas} {block} /></li>
		{/each}
	</ul>
{/if}

{#if opened}
	<Modal width={1080} height={760} label="Prototype review" sheet onclose={() => canvas.prototypes.close()} data-project-prototype-review="">
		<div class="flex h-full min-h-0 flex-col overflow-hidden">
			{#key opened.id}<PrototypeReviewHost {canvas} block={opened} variant={viewport.phone ? "narrow" : "wide"} />{/key}
		</div>
	</Modal>
{/if}
