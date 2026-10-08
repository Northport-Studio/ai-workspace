<script lang="ts" module>
	/** Something else the selection can do, beside grouping and starting a spec: `Take into workspace`. */
	export interface SelectionAction {
		id: string;
		label: string;
		/** Tooltip. */
		title?: string;
		/** The action opens a menu (a `▾` after its label); `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Its menu is open. */
		expanded?: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Number of selected blocks. */
		count: number;
		/** Pinned blocks: with nothing selected a spec starts from these alone. */
		pinned?: number;
		/** Selected titles joined, or what happens with nothing selected. */
		summary: string;
		disabled?: boolean;
		oncreate: () => void;
		/** "Work →" was pressed: a new project that skips the spec. The button shows only when this is set. */
		onstart?: () => void;
		/** False on a project's canvas: a project is a task already, so there is no "Create spec" there. */
		spec?: boolean;
		/** Number of selected blocks that would go into a new group. The "Group" button shows from two up. */
		groupable?: number;
		/** "Group" was pressed (also Ctrl/Cmd+G on the canvas). */
		ongroup?: () => void;
		/** The key for it as this machine writes it: `⌘G`, `Ctrl G`. */
		groupKeys?: string;
		/** Further actions on the selection, shown before "Group". */
		actions?: SelectionAction[];
		/** `anchor` is the button that was pressed, for an action that opens a menu. */
		onaction?: (id: string, anchor: HTMLElement) => void;
		/** Positioning classes from the canvas (it sits bottom centre). */
		class?: string;
	}

	let { count, pinned = 0, summary, disabled = false, oncreate, onstart, spec = true, groupable = 0, ongroup, groupKeys = "Ctrl G", actions = [], onaction, class: klass = "" }: Props = $props();

	const blocks = (n: number) => `${n} BLOCK${n === 1 ? "" : "S"}`;
	const head = $derived(count > 0 ? `SELECTION · ${blocks(count)}` : pinned > 0 ? `PINNED · ${blocks(pinned)}` : "NO SELECTION");
</script>

<div
	class={cx(
		"pointer-events-auto flex max-w-full flex-wrap items-center justify-end gap-x-[8px] gap-y-[5px] rounded-panel border bg-surface py-[5px] pl-[14px] pr-[5px] shadow-overlay",
		count > 0 ? "border-accent" : "border-line",
		klass,
	)}
>
	<div class="mr-auto flex min-w-0 flex-col gap-[2px] pr-[2px]">
		<span class="font-mono text-small font-medium text-fg-muted">{head}</span>
		<span class="max-w-[280px] truncate text-small text-fg">{summary}</span>
	</div>
	{#each actions as action (action.id)}
		<button
			type="button"
			{disabled}
			title={action.title}
			data-selection-action={action.id}
			aria-haspopup={action.menu ? "menu" : undefined}
			aria-expanded={action.menu ? (action.expanded ?? false) : undefined}
			class={cx(
				"flex items-center gap-[6px] whitespace-nowrap rounded-panel border border-line-strong px-[11px] py-[8px] text-small text-fg hover:bg-surface-active disabled:opacity-55 disabled:hover:bg-transparent",
				action.expanded ? "bg-surface-active" : "bg-transparent",
				// The caret is decoration: generated, so it is not part of the button's text.
				action.menu && "after:text-small after:text-fg-muted after:content-['▾']",
			)}
			onclick={(event) => onaction?.(action.id, event.currentTarget)}
		>
			{action.label}
		</button>
	{/each}
	{#if ongroup && groupable >= 2}
		<button
			type="button"
			{disabled}
			title="Group the selected blocks ({groupKeys})"
			class="flex items-center gap-[6px] whitespace-nowrap rounded-panel border border-line-strong bg-transparent px-[11px] py-[8px] text-small text-fg hover:bg-surface-active disabled:opacity-55 disabled:hover:bg-transparent"
			onclick={() => ongroup()}
		>
			Group <kbd class="hidden font-mono text-small text-fg-muted sm:inline">{groupKeys}</kbd>
		</button>
	{/if}
	{#if spec && onstart}
		<button
			type="button"
			{disabled}
			title="New project that starts working right away, without a spec"
			class="whitespace-nowrap rounded-panel border border-line-strong bg-transparent px-[11px] py-[8px] text-small text-fg hover:bg-surface-active disabled:opacity-55 disabled:hover:bg-transparent"
			onclick={() => onstart()}
		>
			Work →
		</button>
	{/if}
	{#if spec}
	<button
		type="button"
		{disabled}
		class="whitespace-nowrap rounded-panel border-none bg-accent px-[14px] py-[9px] text-small font-semibold text-accent-contrast hover:brightness-110 disabled:opacity-55 disabled:hover:brightness-100"
		onclick={() => oncreate()}
	>
		Create spec →
	</button>
	{/if}
</div>
