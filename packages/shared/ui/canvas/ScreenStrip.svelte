<script lang="ts" module>
	/** One picture in the strip: a prototype's screen, or a picture of a reply or a file. */
	export interface StripThumb {
		id: string;
		name: string;
		src: string;
		/** `false` greys it out: a screen left out of the next round. */
		kept?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The row over a picture looked at large, as a prototype's screen shows it: "2 of 6", the strip of thumbnails and
	 * the arrows to the one before and after. `lead` goes first ("All screens"), `children` last (the screen's
	 * actions). The keys are the owner's: it knows whether ← and → are free.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		thumbs: StripThumb[];
		currentId: string;
		/** "Screen" or "image": the arrows' labels. */
		noun?: string;
		onstep: (id: string) => void;
		lead?: Snippet;
		children?: Snippet;
	}

	let { thumbs, currentId, noun = "screen", onstep, lead, children }: Props = $props();

	const at = $derived(thumbs.findIndex((t) => t.id === currentId));
	const prev = $derived(thumbs[at - 1]);
	const next = $derived(thumbs[at + 1]);
</script>

<div class="flex min-w-0 flex-none items-center gap-2" data-screen-strip>
	{#if lead}{@render lead()}{/if}
	<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2) tabular-nums" data-screen-index>{at + 1} of {thumbs.length}</span>
	<span class="flex-1"></span>
	<span class="flex min-w-0 items-center gap-1.5 overflow-x-auto">
		{#each thumbs as thumb (thumb.id)}
			<button type="button" class="flex-none border-none bg-transparent p-0" aria-label={thumb.name} aria-current={thumb.id === currentId ? "true" : undefined} title={thumb.name} onclick={() => onstep(thumb.id)}>
				<img src={thumb.src} alt="" loading="lazy" class={["block h-8 w-12 rounded-(--r-2) border object-cover object-left-top", thumb.id === currentId ? "border-accent-text" : "border-line opacity-60", thumb.kept === false && "grayscale"]} />
			</button>
		{/each}
	</span>
	<IconButton label="Previous {noun}" shortcut="←" disabled={!prev} onclick={() => prev && onstep(prev.id)}><Icon name="chevron-left" size={16} /></IconButton>
	<IconButton label="Next {noun}" shortcut="→" disabled={!next} onclick={() => next && onstep(next.id)}><Icon name="chevron-right" size={16} /></IconButton>
	{#if children}{@render children()}{/if}
</div>
