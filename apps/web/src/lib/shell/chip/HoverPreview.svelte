<script lang="ts">
	/*
	 * The hover preview of an object (Pane's `.p-preview`): its kind and project, title, what is known of it. `static`
	 * draws it in place (the catalog). A mod's entity (`studio.video`) also shows the mods' `entity.hover` views for it,
	 * in its project: what they read of the entity, under what the chip knows.
	 */
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { Icon } from "@yard/shared/ui";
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

	// ui-state: "Copied" after Copy link, for a moment
	let copied = $state(false);
	async function copyLink() {
		if (!model.href) return;
		try {
			await navigator.clipboard.writeText(new URL(model.href, location.origin).href);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			copied = false;
		}
	}
	// Open and Copy link: only when there is something to open.
	const actions = $derived(!!model.href && (model.state === "ok" || model.state === "archived"));
</script>

<div
	{id}
	class="p-preview"
	class:static={inPlace}
	class:is-open={!inPlace}
	role={actions ? "dialog" : "tooltip"}
	aria-label={actions ? model.title : undefined}
	data-kind={model.kind}
	style:left={inPlace ? undefined : `${left ?? 0}px`}
	style:top={inPlace ? undefined : `${top ?? 0}px`}
	data-state={model.state}
	{onpointerenter}
	{onpointerleave}
>
	{#if model.thumb}<div class="p-scene" style:background-image="url({JSON.stringify(model.thumb)})" aria-hidden="true"></div>{/if}
	<div class="p-preview-head"><Icon name={model.icon} class="p-i {model.state === 'loading' ? 'animate-spin' : ''}" /><span class="p-ell">{model.head}</span></div>
	<div class="p-preview-title">
		{#if model.href}<a class="p-link" href={model.href}>{model.title}</a>{:else}{model.title}{/if}
	</div>
	{#if model.body}<div class="p-preview-body">{model.body}</div>{:else}<div class="pb-2"></div>{/if}
	{#if views}
		<div class="hover-views" data-entity-hover>{@render views()}</div>
	{:else if registry && entity && workspaceId && model.state === "ok" && registry.forSlot("entity.hover").length}
		<div class="hover-views" data-entity-hover>
			<SlotHost {registry} slot="entity.hover" {workspaceId} context={{ entity }} open={follow} />
		</div>
	{/if}
	{#if model.meta.length}
		<div class="p-preview-meta">
			{#each model.meta as m, i (i)}<span class="p-ell">{m}</span>{/each}
		</div>
	{/if}
	{#if actions}
		<div class="p-preview-meta acts" data-preview="actions">
			<a class="p-btn sm ghost" href={model.href}><Icon name="external-link" class="p-i sm" />Open</a>
			<button type="button" class="p-btn sm ghost" onclick={() => void copyLink()}><Icon name={copied ? "check" : "link"} class="p-i sm" />{copied ? "Copied" : "Copy link"}</button>
		</div>
	{/if}
</div>

<style>
	.hover-views {
		padding: 0 12px 10px;
		min-width: 0;
	}
	.hover-views:empty {
		display: none;
	}
	.p-scene {
		background-size: cover;
		background-position: center;
	}
	.acts {
		gap: 4px;
		padding: 4px 8px;
		background: var(--raised);
	}
	.p-preview-meta + .acts {
		border-top: 0;
	}
</style>
