<script lang="ts" module>
	import type { EntityRef } from "../../src/entity/index.ts";

	/** Something in the draft, as a chip of the bar. */
	export interface DraftChip {
		key: string;
		ref: EntityRef;
		label: string;
	}
	export type DraftStep = "collect" | "setup";
</script>

<script lang="ts">
	/*
	 * The draft over whatever is being read: its name, what was dropped in, and the two steps. Takes drops through
	 * `data-drop-target="draft"` (the drag system does them). Stateless: the name and the step live in the draft.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import ResourceChip from "../resource/ResourceChip.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		chips: DraftChip[];
		step: DraftStep;
		/** The list of what came along is open. */
		listOpen?: boolean;
		/** Something is being dragged: the bar shows it takes it. */
		dropping?: boolean;
		/** Chips shown before "N more". */
		shown?: number;
		ontitle: (title: string) => void;
		onstep: (step: DraftStep) => void;
		onlist: (open: boolean) => void;
		oncontinue: () => void;
		onremove: (key: string) => void;
		ondiscard: () => void;
		onopenchip?: (ref: EntityRef) => void;
	}

	let { title, chips, step, listOpen = false, dropping = false, shown = 3, ontitle, onstep, onlist, oncontinue, onremove, ondiscard, onopenchip }: Props = $props();

	const visible = $derived(chips.slice(0, shown));
	const more = $derived(chips.length - visible.length);
	const COLLECT = 1;
	const SETUP = 2;
</script>

{#snippet stepButton(number: number, name: string, value: DraftStep)}
	{@const on = step === value}
	<button type="button" class={cx("inline-flex min-h-8 flex-none items-center gap-2 rounded-control border-none bg-transparent px-1 text-small hover:text-fg", on ? "font-semibold text-fg" : "text-fg-muted")} aria-current={on ? "step" : undefined} data-draft-step={value} onclick={() => onstep(value)}>
		<span class={cx("grid size-[22px] flex-none place-items-center rounded-full text-small", on ? "bg-accent font-semibold text-accent-contrast" : "border border-line-strong")}>{number}</span>{name}
	</button>
{/snippet}

<div class={cx("frame-stone relative flex min-h-16 flex-none flex-wrap items-center gap-x-3 gap-y-2 bg-bg px-4 py-2 text-fg", dropping ? "outline-2 -outline-offset-4 outline-dashed outline-accent-text" : "")} data-drop-target="draft" data-draft-bar={step} role="region" aria-label="Draft">
	<Icon name="pencil" size={16} class="flex-none text-fg-muted" />
	<input class="w-[180px] min-w-0 flex-none truncate rounded-control border-none bg-transparent px-1 py-1 text-body font-semibold text-fg placeholder:text-fg-muted hover:bg-surface-hover focus:bg-surface-hover max-sm:flex-1" aria-label="What the draft is called" placeholder="New project" value={title} oninput={(event) => ontitle(event.currentTarget.value)} data-draft-title />
	<div class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden max-sm:order-last max-sm:basis-full max-sm:overflow-x-auto" data-draft-chips={chips.length}>
		{#each visible as chip (chip.key)}
			<ResourceChip ref={chip.ref} label={chip.label} removable onremove={() => onremove(chip.key)} onopen={onopenchip} />
		{/each}
		{#if more > 0}
			<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover" aria-expanded={listOpen} data-draft-more={more} onclick={() => onlist(!listOpen)}><Icon name="paperclip" size={14} />{more} more</button>
		{:else if chips.length === 0}
			<span class="min-w-0 truncate text-small text-fg-muted" data-draft-empty>Drop anything here, from any page</span>
		{/if}
	</div>
	<div class="flex flex-none items-center gap-2">
		{@render stepButton(COLLECT, "Collect", "collect")}
		{@render stepButton(SETUP, "Set up", "setup")}
	</div>
	{#if step === "collect"}
		{#if listOpen}
			<span data-draft-close><Button variant="secondary" onclick={() => onlist(false)}>Close</Button></span>
		{:else}
			<span data-draft-continue><Button variant="primary" onclick={oncontinue}>Continue</Button></span>
		{/if}
	{/if}
	<span data-draft-discard><IconButton label="Discard this draft" variant="bare" size={32} onclick={ondiscard}><Icon name="close" size={16} /></IconButton></span>
</div>
