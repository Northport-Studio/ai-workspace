<script lang="ts">
	/*
	 * What a drag looks like: the draft bar's place to drop while one is on, the one DropZone laid over the target under
	 * the pointer, the attach menu and the selection menu. All of it comes from `drag.svelte.ts`.
	 */
	import { DropZone, Icon, Menu, MenuItem, SelectionMenu } from "@yard/shared/ui";
	import type { DragSystem } from "./drag.svelte.ts";

	let { drag }: { drag: DragSystem } = $props();
	const verdict = $derived(drag.verdict);
	const small = $derived(!!verdict && verdict.rect.height < 90);
	// The menu hangs from a point on the page, not a button.
	let anchor = $state<HTMLElement | null>(null);
</script>

{#if verdict}
	<div class="pointer-events-none fixed z-40" style="left:{verdict.rect.left}px;top:{verdict.rect.top}px;width:{small ? Math.max(verdict.rect.width, 300) : verdict.rect.width}px;{small ? `min-height:${verdict.rect.height}px` : `height:${verdict.rect.height}px`}" data-drop-layer={verdict.refusal ? "refused" : "takes"}>
		<DropZone over label={verdict.label} refusal={verdict.refusal} overlay={small ? "solid" : "light"} class="h-full" />
	</div>
{/if}

{#if drag.selection}
	{@const offer = drag.selection}
	<SelectionMenu ref={offer.ref} about={offer.about} x={offer.x} y={offer.y} targets={drag.targets} onask={(question) => drag.ask(question)} onstart={() => drag.startFrom()} onattach={(target) => drag.attachSelection(target)} oncopy={() => void drag.copySelection()} onclose={() => drag.closeSelection()} />
{/if}

{#if drag.attaching}
	{@const items = drag.attaching.items}
	<span bind:this={anchor} class="pointer-events-none fixed size-px" style="left:{drag.attaching.x}px;top:{drag.attaching.y}px" aria-hidden="true"></span>
	<Menu {anchor} placement="bottom-start" width={260} label="Attach to" onclose={() => drag.closeAttach()}>
		{#each drag.targets as target (target.id)}
			<MenuItem onselect={() => void drag.attachTo(target, items)}>
				{#snippet leading()}<Icon name={target.icon ?? "layers"} size={16} class="flex-none text-fg-muted" />{/snippet}
				<span class="truncate" data-attach-target={target.id}>Attach to {target.label}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}
