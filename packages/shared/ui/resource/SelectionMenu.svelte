<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** Where a selection can be attached: your context, or a project. */
	export interface SelectionMenuTarget {
		id: string;
		label: string;
		icon?: IconName;
	}
</script>

<script lang="ts">
	/*
	 * What selected lines or text offer: Ask, Start a project from this, Attach, Copy a reference. Its chip is the
	 * selection as a thing to drag. The only state is the question being typed and whether Attach is unfolded.
	 */
	import type { EntityRef } from "../../src/entity/index.ts";
	import Icon from "../Icon.svelte";
	import ResourceChip from "./ResourceChip.svelte";

	interface Props {
		/** The selection as a reference; shown as a chip that drags. */
		ref: EntityRef;
		/** What the question is about: "these 2 lines", "this". */
		about: string;
		/** The corner of the page it opens at, kept on screen by the caller. */
		x: number;
		y: number;
		targets?: SelectionMenuTarget[];
		onask: (question: string) => void;
		onstart: () => void;
		onattach: (target: SelectionMenuTarget) => void;
		oncopy: () => void;
		onclose: () => void;
	}

	let { ref, about, x, y, targets = [], onask, onstart, onattach, oncopy, onclose }: Props = $props();

	let question = $state("");
	let unfolded = $state(false);
	const ROW = "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-(--r-2) border-none bg-transparent px-2.5 text-left text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover) max-sm:min-h-11";
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	role="dialog"
	aria-label="What to do with the selection"
	tabindex="-1"
	class="fixed z-50 flex w-[340px] max-w-[calc(100vw-16px)] flex-col gap-0.5 rounded-(--r-3) border border-line bg-(--panel) p-1.5 shadow-overlay"
	style="left:{x}px;top:{y}px"
	data-selection-menu
	onkeydown={(event) => {
		if (event.key === "Escape") onclose();
	}}
>
	<div class="px-1 pb-1"><ResourceChip {ref} size="sm" /></div>
	<input
		class="mb-1 h-11 w-full rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-md)/(--lh) text-fg placeholder:text-(--text-2)"
		placeholder="Ask about {about}"
		aria-label="Ask about {about}"
		data-selection-ask
		bind:value={question}
		onkeydown={(event) => {
			if (event.key === "Enter" && question.trim()) onask(question.trim());
		}}
	/>
	<button type="button" class={ROW} data-selection-start onclick={onstart}><Icon name="layers" size={16} class="flex-none" />Start a project from this</button>
	<button type="button" class={ROW} aria-expanded={unfolded} data-selection-attach onclick={() => (unfolded = !unfolded)}>
		<Icon name="paperclip" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Attach to a project or your context</span><Icon name={unfolded ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
	</button>
	{#if unfolded}
		<div class="flex max-h-[200px] flex-col gap-0.5 overflow-y-auto pl-6" data-selection-targets>
			{#each targets as target (target.id)}
				<button type="button" class={ROW} data-selection-target={target.id} onclick={() => onattach(target)}><Icon name={target.icon ?? "layers"} size={14} class="flex-none" /><span class="min-w-0 truncate">{target.label}</span></button>
			{/each}
		</div>
	{/if}
	<button type="button" class={ROW} data-selection-copy onclick={oncopy}><Icon name="link" size={16} class="flex-none" />Copy a reference</button>
</div>
