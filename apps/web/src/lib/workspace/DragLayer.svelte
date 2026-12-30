<script lang="ts">
	/*
	 * What a drag looks like: the draft bar's place to drop while one is on, the one DropZone laid over the target under
	 * the pointer, the attach menu (a right-click on a thing of the workspace: its rich menu, as its sidebar row has) and
	 * the selection menu. All of it comes from `drag.svelte.ts`.
	 */
	import { DropZone, Icon, Menu, MenuItem, NavItemMenu, PaneDropZone, SelectionMenu } from "@yard/shared/ui";
	import type { DragSystem } from "./drag.svelte.ts";

	let { drag }: { drag: DragSystem } = $props();
	const verdict = $derived(drag.verdict);
	const small = $derived(!!verdict && verdict.rect.height < 90);
	/** The words beside a row or tab: at its right, or its left when the window ends first. */
	const flip = $derived(!!verdict && verdict.rect.left + verdict.rect.width + 340 > window.innerWidth);
	// The menu hangs from a point on the page, not a button.
	let anchor = $state<HTMLElement | null>(null); // ui-state: the point the menu hangs from
	const rich = $derived(drag.attaching ? drag.richMenu() : null);
</script>

{#if verdict?.pane && (verdict.pane.kind === "edge" || verdict.pane.kind === "between")}
	<!-- Split panes: the half of a pane a new column or row takes, or a "+" on the line between two panes. -->
	<div class="pointer-events-none fixed z-40 p-1" style="left:{verdict.rect.left}px;top:{verdict.rect.top}px;width:{verdict.rect.width}px;height:{verdict.rect.height}px">
		<PaneDropZone kind={verdict.pane.kind} label={verdict.label} refusal={verdict.refusal} axis={verdict.pane.kind === "edge" ? (verdict.pane.side === "top" || verdict.pane.side === "bottom" ? "y" : "x") : verdict.pane.axis} />
	</div>
{:else if verdict?.row}
	<!-- A row or a tab: a ring around it alone, and its words beside it where they cover no neighbour. -->
	<div class={["pointer-events-none fixed z-40 rounded-(--r-2) border-2", verdict.refusal ? "border-danger bg-danger-bg/40" : "border-accent-text bg-accent-subtle/40"]} style="left:{verdict.rect.left}px;top:{verdict.rect.top}px;width:{verdict.rect.width}px;height:{verdict.rect.height}px" data-drop-layer={verdict.refusal ? "refused" : "takes"} data-drop-row>
		<span role="status" class={["absolute top-1/2 flex w-max max-w-[320px] -translate-y-1/2 items-center gap-1.5 rounded-(--r-2) border px-2 py-1 text-(length:--text-sm)/(--lh) font-medium shadow-overlay", flip ? "right-full mr-2" : "left-full ml-2", verdict.refusal ? "border-danger bg-danger-bg text-danger-text" : "border-line bg-(--panel) text-fg"]}><Icon name={verdict.refusal ? "ban" : "paperclip"} size={14} class="flex-none" /><span class="min-w-0">{verdict.refusal ?? verdict.label}</span></span>
	</div>
{:else if verdict}
	<div class="pointer-events-none fixed z-40" style="left:{verdict.rect.left}px;top:{verdict.rect.top}px;width:{small ? Math.max(verdict.rect.width, 300) : verdict.rect.width}px;{small ? `min-height:${verdict.rect.height}px` : `height:${verdict.rect.height}px`}" data-drop-layer={verdict.refusal ? "refused" : "takes"}>
		<DropZone over label={verdict.label} refusal={verdict.refusal} overlay={small ? "solid" : "light"} class="h-full" />
	</div>
{/if}

{#if drag.selection}
	{@const offer = drag.selection}
	<SelectionMenu ref={offer.ref} about={offer.about} x={offer.x} y={offer.y} targets={drag.targets} onask={(question) => drag.ask(question)} onstart={() => drag.startFrom()} onattach={(target) => drag.attachSelection(target)} oncopy={() => void drag.copySelection()} onclose={() => drag.closeSelection()} />
{/if}

{#if drag.attaching && rich}
	<span bind:this={anchor} class="pointer-events-none fixed size-px" style="left:{drag.attaching.x}px;top:{drag.attaching.y}px" aria-hidden="true"></span>
	<NavItemMenu {anchor} point={{ x: drag.attaching.x, y: drag.attaching.y }} href={rich.nav.href || undefined} title={rich.nav.title} icon={rich.nav.icon} onclose={() => drag.closeAttach()} {...rich.model} />
{:else if drag.attaching}
	{@const items = drag.attaching.items}
	<span bind:this={anchor} class="pointer-events-none fixed size-px" style="left:{drag.attaching.x}px;top:{drag.attaching.y}px" aria-hidden="true"></span>
	<Menu {anchor} placement="bottom-start" width={260} label="Attach to" onclose={() => drag.closeAttach()}>
		{#each drag.targets as target (target.id)}
			<MenuItem onselect={() => void drag.attachTo(target, items)}>
				{#snippet leading()}<Icon name={target.icon ?? "layers"} size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span class="truncate" data-attach-target={target.id}>Attach to {target.label}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}
