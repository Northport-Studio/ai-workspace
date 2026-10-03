<script lang="ts" module>
	/** Something else the selection can do, beside grouping and starting a spec: `Link to project ▾`, `Take into workspace`. */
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
		/** Blocks a spec would start from when nothing is selected: the whole canvas. */
		total?: number;
		/** Selected titles joined, or what happens with nothing selected. */
		summary: string;
		disabled?: boolean;
		oncreate: () => void;
		/** "Start working →" was pressed: a new project that skips the spec. The button shows only when this is set. */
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
		/** Positioning classes from the canvas (the design puts it bottom-right). */
		class?: string;
	}

	let { count, total = 0, summary, disabled = false, oncreate, onstart, spec = true, groupable = 0, ongroup, groupKeys = "Ctrl G", actions = [], onaction, class: klass = "" }: Props = $props();

	const blocks = (n: number) => `${n} BLOCK${n === 1 ? "" : "S"}`;
	const head = $derived(count > 0 ? `SELECTION · ${blocks(count)}` : total > 0 ? `WHOLE CANVAS · ${blocks(total)}` : "EMPTY CANVAS");
</script>

<div
	class={cx(
		"pointer-events-auto flex max-w-full flex-wrap items-center justify-end gap-x-[8px] gap-y-[5px] rounded-[12px] border bg-surface-3 py-[5px] pl-[14px] pr-[5px] leading-[normal] shadow-toolbar",
		count > 0 ? "border-accent/50" : "border-line-soft",
		klass,
	)}
>
	<div class="mr-auto flex min-w-0 flex-col gap-[2px] pr-[2px]">
		<span class="font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">{head}</span>
		<span class="max-w-[280px] truncate text-[12px] text-fg-2">{summary}</span>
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
				"flex items-center gap-[6px] whitespace-nowrap rounded-[8px] border border-line-3 px-[11px] py-[8px] text-[12.5px] text-fg hover:bg-hover-3 disabled:opacity-55 disabled:hover:bg-transparent",
				action.expanded ? "bg-hover-3" : "bg-transparent",
				// The caret is decoration: generated, so it is not part of the button's text.
				action.menu && "after:text-[9px] after:text-fg-4 after:content-['▾']",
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
			class="flex items-center gap-[6px] whitespace-nowrap rounded-[8px] border border-line-3 bg-transparent px-[11px] py-[8px] text-[12.5px] text-fg hover:bg-hover-3 disabled:opacity-55 disabled:hover:bg-transparent"
			onclick={() => ongroup()}
		>
			Group <kbd class="hidden font-mono text-[10px] text-fg-4 sm:inline">{groupKeys}</kbd>
		</button>
	{/if}
	{#if spec && onstart}
		<button
			type="button"
			{disabled}
			title="New project that starts working right away, without a spec"
			class="whitespace-nowrap rounded-[8px] border border-line-3 bg-transparent px-[11px] py-[8px] text-[12.5px] text-fg hover:bg-hover-3 disabled:opacity-55 disabled:hover:bg-transparent"
			onclick={() => onstart()}
		>
			Start working →
		</button>
	{/if}
	{#if spec}
	<button
		type="button"
		{disabled}
		class="whitespace-nowrap rounded-[8px] border-none bg-accent px-[14px] py-[9px] text-[12.5px] font-semibold text-white hover:brightness-110 disabled:opacity-55 disabled:hover:brightness-100"
		onclick={() => oncreate()}
	>
		Create spec →
	</button>
	{/if}
</div>
