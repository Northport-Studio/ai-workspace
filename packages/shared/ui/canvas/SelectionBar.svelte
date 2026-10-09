<script lang="ts" module>
	/** Something else the selection can do, beside grouping and starting a spec: `Take into workspace`. */
	export interface SelectionAction {
		id: string;
		label: string;
		/** Tooltip. */
		title?: string;
		/** The action opens a menu (a caret after its label); `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Its menu is open. */
		expanded?: boolean;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		/** Number of selected blocks. */
		count: number;
		/** Pinned blocks: with nothing selected a spec starts from these alone. */
		pinned?: number;
		/** Selected titles joined, or what happens with nothing selected. */
		summary: string;
		disabled?: boolean;
		oncreate: () => void;
		/** "Start work without a spec" was pressed: a new project that skips the spec. The button shows only when this is set. */
		onstart?: () => void;
		/** False on a project's canvas: a project is a task already, so there is no "Write spec" there. */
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
		/** A full-width strip across the bottom of a narrow board instead of a floating card; with nothing selected, one row of Write spec and "…". */
		docked?: boolean;
	}

	let { count, pinned = 0, summary, disabled = false, oncreate, onstart, spec = true, groupable = 0, ongroup, groupKeys = "Ctrl G", actions = [], onaction, class: klass = "", docked = false }: Props = $props();

	/** The docked row's "…" menu: what does not fit beside Write spec. */
	let moreAnchor = $state<HTMLElement | null>(null);
	const collapsed = $derived(docked && count === 0 && spec);

	const blocks = (n: number) => `${n} block${n === 1 ? "" : "s"}`;
	const head = $derived(count > 0 ? `${blocks(count)} selected` : pinned > 0 ? `No selection, ${pinned} pinned block${pinned === 1 ? "" : "s"}` : "No selection");

	const SECONDARY =
		"inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-control border border-line-strong px-3.5 text-body font-medium text-fg transition-colors duration-150 hover:bg-surface-hover disabled:pointer-events-none disabled:opacity-60";
</script>

{#if collapsed}
	<div class={cx("pointer-events-auto flex w-full items-center gap-2 border-t border-line bg-surface py-1.5 pl-4 pr-2", klass)} data-selection-docked="collapsed">
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted" data-selection-head>{head}</span>
		{#if onstart || actions.length}
			<button
				type="button"
				{disabled}
				aria-label="More ways to start"
				aria-haspopup="menu"
				aria-expanded={moreAnchor !== null}
				class={cx("grid size-11 flex-none place-items-center rounded-control border-none text-fg-muted hover:bg-surface-hover hover:text-fg disabled:opacity-60", moreAnchor ? "bg-surface-active" : "bg-transparent")}
				onclick={(event) => (moreAnchor = moreAnchor ? null : event.currentTarget)}
			>
				<Icon name="dots" size={20} />
			</button>
		{/if}
		<Button variant="primary" {disabled} onclick={() => oncreate()}>Write spec</Button>
	</div>
	{#if moreAnchor}
		<Menu anchor={moreAnchor} placement="top-end" width={260} label="More ways to start" onclose={() => (moreAnchor = null)}>
			{#if onstart}<MenuItem onselect={() => ((moreAnchor = null), onstart())}>Start work without a spec</MenuItem>{/if}
			{#each actions as action (action.id)}
				<MenuItem onselect={() => { const anchor = moreAnchor!; moreAnchor = null; onaction?.(action.id, anchor); }}>{action.label}</MenuItem>
			{/each}
		</Menu>
	{/if}
{:else}
<div
	class={cx(
		"pointer-events-auto flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-2 bg-surface py-2 pl-4 pr-2",
		docked ? "w-full border-t border-line" : "rounded-panel border border-line shadow-overlay",
		klass,
	)}
	data-selection-docked={docked ? "open" : undefined}
>
	<div class="mr-auto flex min-w-0 flex-col pr-1">
		<span class="text-small font-medium text-fg" data-selection-head>{head}</span>
		<span class="max-w-[280px] truncate text-small text-fg-muted">{summary}</span>
	</div>
	{#each actions as action (action.id)}
		<button
			type="button"
			{disabled}
			title={action.title}
			data-selection-action={action.id}
			aria-haspopup={action.menu ? "menu" : undefined}
			aria-expanded={action.menu ? (action.expanded ?? false) : undefined}
			class={cx(SECONDARY, action.expanded ? "bg-surface-active" : "bg-surface")}
			onclick={(event) => onaction?.(action.id, event.currentTarget)}
		>
			{action.label}
			{#if action.menu}<Icon name="chevron-down" size={16} class="flex-none text-fg-muted" />{/if}
		</button>
	{/each}
	{#if ongroup && groupable >= 2}
		<button type="button" {disabled} title="Group the selected blocks ({groupKeys})" class={cx(SECONDARY, "bg-surface")} onclick={() => ongroup()}>
			Group <kbd class="hidden font-mono text-small text-fg-muted sm:inline">{groupKeys}</kbd>
		</button>
	{/if}
	{#if spec && onstart}
		<Button variant="secondary" {disabled} title="A new project that starts working right away, without a spec" onclick={() => onstart()}>Start work without a spec</Button>
	{/if}
	{#if spec}
		<Button variant="primary" {disabled} onclick={() => oncreate()}>Write spec</Button>
	{/if}
</div>
{/if}
