<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { ObjectState } from "./types.ts";

	/** What a hover preview says of an object: the app builds it from what it knows (its object cache). */
	export interface HoverPreviewModel {
		state: ObjectState;
		icon: IconName;
		/** "Item · SHED", "Doc", … */
		head: string;
		title: string;
		/** What can be said about it, in words. */
		body: string;
		meta: string[];
		href?: string;
		/** The registry kind (`item`, `run`, `prototype`), on the card as `data-kind`. */
		kind?: string;
		/** A picture of it (a prototype's screen, a photo): the card's scene, above the head. */
		thumb?: string;
	}
</script>

<script lang="ts">
	/*
	 * Pane's HoverPreview (`.p-preview`, F48): the card an object chip or link opens on hover or focus, with the object's
	 * kind and project, title, what is known of it and its facts; missing and no-access say so. Stateless: the app
	 * decides when it shows and where (`left`, `top` from `anchorTo`), and what goes under the body (`views`, a mod's
	 * `entity.hover` views) and in the foot (`actions`: Open, Copy link). With actions it is a small dialog (it holds
	 * links); without, a tooltip. `static` draws it in the page's flow (the catalog, a sheet).
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		model: HoverPreviewModel;
		/** Drawn in the page's flow, not floating. */
		static?: boolean;
		/** Floating: where, in viewport pixels. */
		left?: number;
		top?: number;
		id?: string;
		/** Under the body: more about the object (a mod's `entity.hover` views). */
		views?: Snippet;
		/** The foot's buttons (`.p-preview-meta`): Open, Copy link. */
		actions?: Snippet;
		onpointerenter?: () => void;
		onpointerleave?: () => void;
	}

	let { model, static: inPlace = false, left, top, id, views, actions, onpointerenter, onpointerleave }: Props = $props();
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
	{#if views}<div class="hover-views" data-entity-hover>{@render views()}</div>{/if}
	{#if model.meta.length}
		<div class="p-preview-meta">
			{#each model.meta as m, i (i)}<span class="p-ell">{m}</span>{/each}
		</div>
	{/if}
	{#if actions}
		<div class="p-preview-meta acts" data-preview="actions">{@render actions()}</div>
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
