<script lang="ts" module>
	/** Something else the selection can do, beside pinning, a spec and starting work: `Frame`, `Show on sheet`, `Take into workspace`. They are in the bar's "More" menu. */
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
		/** Pinned blocks: said when nothing is selected, since work then starts from these alone. */
		pinned?: number;
		/** The selected titles joined: the tooltip of the count. */
		summary: string;
		disabled?: boolean;
		/** "Create spec": a spec block next to the selection, connected to each selected block. */
		oncreate: () => void;
		/** "Start work": a project with the selection as its context and no spec. The primary button; without it "Create spec" is. */
		onstart?: () => void;
		/** "Pin" (or `pinLabel`): the selection is always part of the agent's context. The button shows only when this is set. */
		onpin?: () => void;
		/** "Unpin" when everything selected is pinned already. */
		pinLabel?: string;
		/** "Prototype": the agent mocks the change from the selection. The button shows only when this is set. */
		onprototype?: () => void;
		/** False on a project's canvas: a project is a task already, so there is no "Create spec" and no "Start work" there. */
		spec?: boolean;
		/** Number of selected blocks that would go into a new group. The "Group" button shows from two up. */
		groupable?: number;
		/** "Group" was pressed (also Ctrl/Cmd+G on the canvas). */
		ongroup?: () => void;
		/** The key for it as this machine writes it: `⌘G`, `Ctrl G`. */
		groupKeys?: string;
		/** Further actions on the selection, in the "More" menu. */
		actions?: SelectionAction[];
		/** `anchor` is the button that was pressed, for an action that opens a menu. */
		onaction?: (id: string, anchor: HTMLElement) => void;
		/** Positioning classes from the canvas (it sits bottom centre). */
		class?: string;
		/** A full-width strip across the bottom of a narrow board instead of a floating card. */
		docked?: boolean;
		/**
		 * A phone: one row, whatever is selected: the count, "More" and the primary button. What the other buttons do (pin,
		 * prototype, group, and "Create spec" beside "Start work") is at the top of the "More" menu.
		 */
		compact?: boolean;
	}

	let { count, pinned = 0, summary, disabled = false, oncreate, onstart, onpin, pinLabel = "Pin", onprototype, spec = true, groupable = 0, ongroup, groupKeys = "Ctrl G", actions = [], onaction, class: klass = "", docked = false, compact = false }: Props = $props();

	/** The "More" menu: what the selection can also do. */
	let moreAnchor = $state<HTMLElement | null>(null);

	const blocks = (n: number) => `${n} block${n === 1 ? "" : "s"}`;
	const head = $derived(count > 0 ? `${blocks(count)} selected` : pinned > 0 ? `No selection, ${pinned} pinned block${pinned === 1 ? "" : "s"}` : "No selection");
	/** One primary button: "Start work" where it is offered, else "Create spec". */
	const primary = $derived(spec && onstart ? "start" : spec ? "create" : null);

	const SECONDARY =
		"inline-flex items-center gap-2 whitespace-nowrap rounded-control border border-line-strong px-3.5 text-body font-medium text-fg transition-colors duration-150 hover:bg-surface-hover disabled:pointer-events-none disabled:opacity-60";
	const height = $derived(docked ? "h-11" : "h-9");
	/** What a phone's bar moves into "More", in the order of the buttons they replace. */
	const folded = $derived(
		compact && count > 0
			? [
					...(onpin ? [{ id: "pin", label: pinLabel, run: () => onpin?.() }] : []),
					...(onprototype ? [{ id: "prototype", label: "Prototype", run: () => onprototype?.() }] : []),
					...(ongroup && groupable >= 2 ? [{ id: "group", label: "Group", run: () => ongroup?.() }] : []),
					...(spec && primary === "start" ? [{ id: "spec", label: "Create spec", run: () => oncreate() }] : []),
				]
			: [],
	);
</script>

<div
	class={cx(
		"pointer-events-auto flex max-w-full items-center justify-end gap-x-2 gap-y-2 bg-surface py-2 pl-4 pr-2",
		docked ? "w-full border-t border-line" : "rounded-panel border border-line shadow-overlay",
		compact ? "flex-nowrap" : "flex-wrap",
		klass,
	)}
	data-selection-docked={docked ? "open" : undefined}
>
	<span class="mr-auto min-w-0 truncate pr-2 text-body font-semibold text-fg" title={summary} data-selection-head>{head}</span>
	{#if onpin && count > 0 && !compact}
		<button type="button" {disabled} class={cx(SECONDARY, height, "bg-surface")} title={pinLabel === "Pin" ? "Always part of the agent's context in this workspace, and of new projects" : "No longer always part of the agent's context"} data-selection-pin onclick={() => onpin()}>
			<Icon name="pin" size={16} class="flex-none text-fg-muted" />{pinLabel}
		</button>
	{/if}
	{#if onprototype && count > 0 && !compact}
		<button type="button" {disabled} class={cx(SECONDARY, height, "bg-surface")} title="The agent mocks the change on your own pages, from what is selected" data-selection-prototype onclick={() => onprototype()}>
			<Icon name="layers" size={16} class="flex-none text-fg-muted" />Prototype
		</button>
	{/if}
	{#if ongroup && groupable >= 2 && !compact}
		<button type="button" {disabled} title="Group the selected blocks ({groupKeys})" class={cx(SECONDARY, height, "bg-surface")} onclick={() => ongroup()}>
			Group <kbd class="hidden font-mono text-small text-fg-muted sm:inline">{groupKeys}</kbd>
		</button>
	{/if}
	{#if actions.length || folded.length}
		<button
			type="button"
			{disabled}
			aria-label="More for the selection"
			title="More"
			aria-haspopup="menu"
			aria-expanded={moreAnchor !== null}
			class={cx("grid flex-none place-items-center rounded-control border border-line-strong text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg disabled:opacity-60", docked ? "size-11" : "size-9", moreAnchor ? "bg-surface-active" : "bg-surface")}
			data-selection-more
			onclick={(event) => (moreAnchor = moreAnchor ? null : event.currentTarget)}
		>
			<Icon name="dots" size={16} />
		</button>
	{/if}
	{#if spec && count > 0}
		{#if primary === "create"}
			<Button variant="primary" size={docked ? "lg" : "md"} {disabled} onclick={() => oncreate()}>Create spec</Button>
		{:else if !compact}
			<button type="button" {disabled} class={cx(SECONDARY, height, "bg-surface")} title="A spec block next to the selection, connected to each selected block" data-selection-spec onclick={() => oncreate()}>
				<Icon name="file-text" size={16} class="flex-none text-fg-muted" />Create spec
			</button>
		{/if}
	{/if}
	{#if primary === "start" && onstart}
		<Button variant="primary" size={docked ? "lg" : "md"} {disabled} title="A new project with the selection as its context, without a spec" onclick={() => onstart()}>Start work</Button>
	{/if}
</div>
{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-end" width={240} label="More for the selection" onclose={() => (moreAnchor = null)}>
		{#each folded as item (item.id)}
			<MenuItem
				onselect={() => {
					moreAnchor = null;
					item.run();
				}}><span class="block truncate" data-selection-pin={item.id === "pin" ? "" : undefined} data-selection-prototype={item.id === "prototype" ? "" : undefined} data-selection-group={item.id === "group" ? "" : undefined} data-selection-spec={item.id === "spec" ? "" : undefined}>{item.label}</span></MenuItem
			>
		{/each}
		{#each actions as action (action.id)}
			<MenuItem
				onselect={() => {
					const anchor = moreAnchor!;
					moreAnchor = null;
					onaction?.(action.id, anchor);
				}}><span class="block truncate" title={action.title} data-selection-action={action.id}>{action.label}</span></MenuItem
			>
		{/each}
	</Menu>
{/if}
