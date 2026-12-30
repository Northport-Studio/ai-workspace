<script lang="ts">
	/* The hover preview of an object (Pane's `.p-preview`): its kind and project, title, what is known of it. `static` draws it in place (the catalog). */
	import { Icon } from "@yard/shared/ui";
	import type { PreviewModel } from "./preview.ts";

	interface Props {
		model: PreviewModel;
		/** Drawn in the page's flow, not floating. */
		static?: boolean;
		/** Floating: where (from `anchorTo`). */
		left?: number;
		top?: number;
		id?: string;
		onpointerenter?: () => void;
		onpointerleave?: () => void;
	}

	let { model, static: inPlace = false, left, top, id, onpointerenter, onpointerleave }: Props = $props();
</script>

<div
	{id}
	class="p-preview"
	class:static={inPlace}
	class:is-open={!inPlace}
	role="tooltip"
	style:left={inPlace ? undefined : `${left ?? 0}px`}
	style:top={inPlace ? undefined : `${top ?? 0}px`}
	data-state={model.state}
	{onpointerenter}
	{onpointerleave}
>
	<div class="p-preview-head"><Icon name={model.icon} class="p-i {model.state === 'loading' ? 'animate-spin' : ''}" /><span class="p-ell">{model.head}</span></div>
	<div class="p-preview-title">
		{#if model.href}<a class="p-link" href={model.href}>{model.title}</a>{:else}{model.title}{/if}
	</div>
	{#if model.body}<div class="p-preview-body">{model.body}</div>{:else}<div class="pb-2"></div>{/if}
	{#if model.meta.length}
		<div class="p-preview-meta">
			{#each model.meta as m, i (i)}<span class="p-ell">{m}</span>{/each}
		</div>
	{/if}
</div>
