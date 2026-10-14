<script lang="ts">
	/*
	 * The head of the floating work composer: a grip to move it, "Start work · stays here while you look around",
	 * minimise and close; under it, while the page's doc is not in the context, the banner that offers to add it.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		title?: string;
		/** Said after the title, lighter. */
		sub?: string;
		onminimise: () => void;
		onclose: () => void;
		/** Pressed on the grip: the dock follows the pointer. Left out, there is no grip. */
		ongrip?: (event: PointerEvent) => void;
		/** The page's doc, while it is not in the context: "“<doc>” is not in context." */
		outside?: { title: string; onadd: () => void; ondismiss: () => void } | null;
	}

	let { title = "Start work", sub = "stays here while you look around", onminimise, onclose, ongrip, outside = null }: Props = $props();
</script>

<div class="flex flex-col" data-work-dock-head>
	{#if ongrip}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="flex h-3 cursor-grab touch-none items-center justify-center active:cursor-grabbing" title="Drag to move" data-work-dock-grip onpointerdown={ongrip}><span class="h-1 w-8 rounded-full bg-line-strong"></span></div>
	{/if}
	<div class="flex min-w-0 items-center gap-2 px-3 pb-1 pt-1">
		<Icon name="play" size={16} class="flex-none text-accent-text" />
		<span class="flex-none text-body font-semibold text-fg">{title}</span>
		{#if sub}<span class="min-w-0 truncate text-small text-fg-muted">· {sub}</span>{/if}
		<span class="flex-1"></span>
		<IconButton label="Minimise" size={28} variant="bare" onclick={onminimise}><Icon name="minus" size={16} /></IconButton>
		<IconButton label="Close" size={28} variant="bare" onclick={onclose}><Icon name="close" size={16} /></IconButton>
	</div>
	{#if outside}
		<div class="mx-2.5 mt-1 flex min-w-0 flex-wrap items-center gap-2 rounded-control bg-info-bg px-2.5 py-1.5 text-small text-fg" role="status" data-work-dock-outside>
			<Icon name="info" size={14} class="flex-none text-info-text" />
			<span class="min-w-0 flex-1">“{outside.title}” is not in context. Work starts only from what you add here.</span>
			<button type="button" class="inline-flex h-7 flex-none items-center gap-1 rounded-control border border-line-strong bg-surface px-2 text-small font-medium text-accent-text hover:bg-surface-hover" data-work-dock-add-doc onclick={outside.onadd}><Icon name="plus" size={12} />Add this doc</button>
			<IconButton label="Dismiss" size={24} variant="bare" onclick={outside.ondismiss}><Icon name="close" size={12} /></IconButton>
		</div>
	{/if}
</div>
