<script lang="ts">
	/*
	 * The app's hover preview of an object: Pane's HoverPreview (`@yard/shared/ui`) with Open and Copy link, and for a
	 * mod's entity (`studio.video`) the mods' `entity.hover` views for it, in its project: what they read of the entity,
	 * under what the chip knows. `static` draws it in place (the catalog).
	 */
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { HoverPreview, Icon } from "@yard/shared/ui";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import SlotHost from "#lib/views/slots/SlotHost.svelte";
	import type { ViewRegistry } from "#lib/views/registry.svelte.ts";
	import { hoverViews } from "./hover-views.ts";
	import type { PreviewModel } from "./preview.ts";

	interface Props {
		model: PreviewModel;
		/** Drawn in the page's flow, not floating. */
		static?: boolean;
		/** Floating: where (from `anchorTo`). */
		left?: number;
		top?: number;
		id?: string;
		/** The entity the mods' `entity.hover` views are drawn for (`hoverEntity`); none: no views. */
		entity?: { id: string; kind: string } | null;
		/** The project (workspace) the entity is in: the views read from it. */
		workspaceId?: string | null;
		/** The views to draw from; by default the one the org layout set (`setHoverViews`), none: no views. */
		registry?: ViewRegistry;
		/** Drawn in place of the slot's views (the catalog, with fixtures). */
		views?: Snippet;
		onpointerenter?: () => void;
		onpointerleave?: () => void;
	}

	let { model, static: inPlace = false, left, top, id, entity = null, workspaceId = null, registry = hoverViews(), views, onpointerenter, onpointerleave }: Props = $props();

	const follow = (ref: unknown) => {
		if (typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string") void goto(ref.href);
	};

	// ui-state: "Copied" (or "Could not copy") after Copy link, for a moment
	let copied = $state<"copied" | "failed" | null>(null);
	async function copyLink() {
		if (!model.href) return;
		copied = (await copyText(new URL(model.href, location.origin).href)) ? "copied" : "failed";
		setTimeout(() => (copied = null), 1500);
	}
	// Open and Copy link: only when there is something to open.
	const acts = $derived(!!model.href && (model.state === "ok" || model.state === "archived"));
	const slotViews = $derived(!!(registry && entity && workspaceId && model.state === "ok" && registry.forSlot("entity.hover").length));
</script>

{#snippet modViews()}
	{#if views}{@render views()}{:else if registry && entity && workspaceId}<SlotHost {registry} slot="entity.hover" {workspaceId} context={{ entity }} open={follow} />{/if}
{/snippet}

{#snippet actions()}
	<a class="p-btn sm ghost" href={model.href}><Icon name="external-link" class="p-i sm" />Open</a>
	<button type="button" class="p-btn sm ghost" onclick={() => void copyLink()}><Icon name={copied === "copied" ? "check" : "link"} class="p-i sm" />{copied === "copied" ? "Copied" : copied === "failed" ? "Could not copy" : "Copy link"}</button>
{/snippet}

<HoverPreview {model} static={inPlace} {left} {top} {id} views={views || slotViews ? modViews : undefined} actions={acts ? actions : undefined} {onpointerenter} {onpointerleave} />
