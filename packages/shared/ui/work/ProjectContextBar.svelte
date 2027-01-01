<script lang="ts" module>
	import type { EntityRef } from "../../src/entity/index.ts";
	import type { IconName } from "../icons.ts";

	/** One thing the project's agent reads: a doc, a prototype, a repository on its branch, an upload. */
	export interface ProjectContextChip {
		id: string;
		ref?: EntityRef;
		label: string;
		/** What it is, after the name in the muted tone: "doc", "prototype", "upload", a repository's branch. */
		kind: string;
		icon?: IconName;
		href?: string;
		removable?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The context row of a project, under its header: "Context", a chip per thing the agent reads (the one context chip,
	 * each removable), "Add", and "or drop anything here". Something dragged over it is taken as context. On a phone it
	 * folds into "Context, N items", which opens the chips under it; in a short pane (`pane-short:`) it steps aside for
	 * the work, the context still a tab or a menu away. Stateless: the caller says what is open and dropped.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import ResourceChip from "../resource/ResourceChip.svelte";

	interface Props {
		chips: ProjectContextChip[];
		onremove?: (id: string) => void;
		onopen?: (id: string) => void;
		/** "Add": what can be added, hung from the button. Without it there is no Add (view access). */
		onadd?: (anchor: HTMLElement) => void;
		/** Whether its Add menu is open. */
		adding?: boolean;
		/** Something is dragged over the row that it takes. */
		dropping?: boolean;
		ondragover?: (event: DragEvent) => void;
		ondragleave?: (event: DragEvent) => void;
		ondrop?: (event: DragEvent) => void;
		/** The label opens everything the project was given (the full list, with how each is kept); `count` is how many. */
		onall?: () => void;
		count?: number;
		/** A phone: the chips are folded behind "Context, N items" unless `open`. */
		open?: boolean;
		ontoggle?: () => void;
		/** More after Add, in the same row: a doc's "Add repo". */
		extra?: Snippet;
		/** Said at the end instead of "or drop anything here", with or without Add: what the row cannot do on this page. */
		hint?: string;
		/** The chips stay on one line and scroll sideways instead of wrapping: a sheet's row (a chip per block), so the canvas under it never moves as blocks come and go. */
		scroll?: boolean;
		/** On the row, for tests and captures: `data-doc-context`, `data-sheet-context`. */
		data?: Record<`data-${string}`, string | number | undefined>;
	}

	let { chips, onremove, onopen, onadd, adding = false, dropping = false, ondragover, ondragleave, ondrop, onall, count: total, open = false, ontoggle, extra, hint, scroll = false, data = {} }: Props = $props();
	const count = $derived(`Context, ${chips.length} ${chips.length === 1 ? "item" : "items"}`);
</script>

<div
	class={["relative flex min-w-0 flex-none items-center gap-2 border-b", scroll ? "max-sm:flex-wrap" : "flex-wrap", "border-line bg-bg px-6 py-2 text-(length:--text-sm)/(--lh) max-sm:px-4 pane-short:hidden", dropping && "outline outline-2 -outline-offset-2 outline-accent"]}
	role="group"
	aria-label="Context: what the agent reads"
	data-project-context-row={chips.length}
	{...data}
	{ondragover}
	{ondragleave}
	{ondrop}
>
	{#if onall}
		<button type="button" class="mr-1 min-h-6 cursor-pointer rounded-(--r-2) border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) hover:text-fg hover:underline max-sm:hidden" aria-label={`All context${total !== undefined ? `, ${total} ${total === 1 ? "item" : "items"}` : ""}`} data-tip="All context" data-project-attached-count={total} onclick={onall}>Context</button>
	{:else}
		<span class="mr-1 font-medium text-(--text-2) max-sm:hidden">Context</span>
	{/if}
	{#if ontoggle}
		<span class="hidden max-sm:flex">
			<Button variant="secondary" haspopup="dialog" expanded={open} onclick={ontoggle}><Icon name="paperclip" size={16} />{count}<Icon name={open ? "chevron-up" : "chevron-down"} size={16} /></Button>
		</span>
	{/if}
	<!-- `scroll`: one line exactly a chip high, empty or not, that scrolls sideways on a wide screen (so the canvas under it never moves as its chips arrive); a phone's opened list wraps as usual. -->
	<div class={[scroll ? "-my-1 flex h-10 min-w-0 flex-[0_1_auto] items-center gap-2 overflow-x-auto overflow-y-hidden py-1 [scrollbar-width:thin] [&>*]:flex-none" : "contents", ontoggle && !open ? "max-sm:hidden" : scroll && "max-sm:contents"]} data-project-context-chips>
		{#each chips as chip (chip.id)}
			<ResourceChip ref={chip.ref} label={chip.label} note={chip.kind} icon={chip.icon} href={chip.href} removable={chip.removable && !!onremove} removeLabel={`Remove ${chip.label} from the context`} onremove={() => onremove?.(chip.id)} onopen={onopen ? () => onopen(chip.id) : undefined} data-project-context-chip={chip.id} />
		{/each}
		{#if onadd}
			<span class="inline-flex" data-context-add><Button variant="ghost" haspopup="menu" expanded={adding} onclick={(event) => onadd(event.currentTarget as HTMLElement)}><Icon name="plus" size={16} />Add</Button></span>
		{/if}
		{#if extra}{@render extra()}{/if}
	</div>
	<!-- The hint takes what is left of the row and goes whole when that is too little: it wraps, after an empty first item, to the clipped second line of a one-line box, never pushing the row onto two lines. -->
	{#if onadd || hint}<span class="flex h-6 min-w-0 flex-[1_1_0] flex-wrap items-center overflow-hidden text-(--text-2) max-md:hidden" title={hint} data-project-context-hint><span class="h-6 w-0" aria-hidden="true"></span><span class="whitespace-nowrap leading-6">{dropping ? "Drop to add it to the context" : (hint ?? "or drop anything here")}</span></span>{/if}
</div>
