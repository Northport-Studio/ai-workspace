<script lang="ts" module>
	export interface FileTreeNode {
		/** Unique key: the path under the tree's root, e.g. "apps/web/src/AssetGrid.tsx". */
		path: string;
		name: string;
		depth: number;
		dir: boolean;
		/** Directories only: expanded or collapsed. */
		open?: boolean;
		/** Uncommitted change, where the root is under git. */
		badge?: "A" | "M" | "D" | "C";
		/** The file has a block on the canvas. */
		onCanvas?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * A file tree with what can be done to a row: open it, put it on the canvas,
	 * and a menu for the rest. On paper in the Files views, dark in the sidebar.
	 */
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import { rovingKeydown } from "../container/roving.ts";

	interface Props {
		nodes: FileTreeNode[];
		/** Path of the open file, if one is. */
		selected?: string;
		tone?: "paper" | "dark";
		label?: string;
		onselect: (path: string) => void;
		ontoggle: (path: string) => void;
		/** File rows get an "Add to canvas" button (and ⌘/Ctrl+Enter). */
		onadd?: (path: string) => void;
		/** Rows get a "More" button, a context menu and the menu key. `anchor` is the row. */
		onmenu?: (node: FileTreeNode, anchor: HTMLElement) => void;
		/**
		 * A file row was pressed (mouse, pen or touch): the caller may turn the press into a drag of the row
		 * (pointer events, not HTML5 drag and drop, so it works in every browser and on touch). A click that
		 * was not a drag still opens the file.
		 */
		onrowpointerdown?: (node: FileTreeNode, event: PointerEvent) => void;
		/** The path whose action is in flight: its button shows as busy. */
		busy?: string | null;
		/** Rows picked for a bulk action; with it the tree takes several (Cmd/Ctrl-click, Shift-click). */
		selection?: ReadonlySet<string>;
		/**
		 * A row was pressed. `toggle` (Cmd/Ctrl) and `range` (Shift) only pick: the file is not opened, the folder not
		 * folded. A plain press picks the row and then opens or folds it as usual.
		 */
		onpick?: (node: FileTreeNode, mods: { toggle: boolean; range: boolean }) => void;
		/** Delete or Backspace on a row: the picked rows are to be deleted. */
		ondelete?: () => void;
		/** Escape on a row: nothing is picked any more. */
		onclear?: () => void;
	}

	let { nodes, selected = "", tone = "paper", label = "Files", onselect, ontoggle, onadd, onmenu, onrowpointerdown, busy = null, selection, onpick, ondelete, onclear }: Props = $props();

	const BADGES = { A: "bg-paper-green", M: "bg-paper-amber", D: "bg-paper-red", C: "bg-red-solid" };
	const BADGE_LABELS = { A: "added", M: "modified", D: "deleted", C: "conflict: two versions wait for a decision" };

	const ROOM = {
		1: "group-hover:pr-[30px] group-focus-within:pr-[30px] [@media(hover:none)]:pr-[30px]",
		2: "group-hover:pr-[54px] group-focus-within:pr-[54px] [@media(hover:none)]:pr-[54px]",
	};

	const paper = $derived(tone === "paper");
	/** The one row in the tab order: the selected file, or the first row. */
	const tabStop = $derived(nodes.some((n) => n.path === selected) ? selected : nodes[0]?.path);

	const picking = (event: MouseEvent | PointerEvent) => !!onpick && (event.metaKey || event.ctrlKey || event.shiftKey);

	function activate(node: FileTreeNode, event: MouseEvent) {
		if (onpick) {
			const mods = { toggle: event.metaKey || event.ctrlKey, range: event.shiftKey };
			onpick(node, mods);
			if (mods.toggle || mods.range) return;
		}
		if (node.dir) ontoggle(node.path);
		else onselect(node.path);
	}

	function keydown(event: KeyboardEvent, node: FileTreeNode) {
		const row = event.currentTarget as HTMLElement;
		if (onmenu && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
			event.preventDefault();
			event.stopPropagation();
			onmenu(node, row);
		} else if (onadd && !node.dir && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			event.stopPropagation();
			onadd(node.path);
		} else if (ondelete && (event.key === "Delete" || event.key === "Backspace") && selection?.size) {
			event.preventDefault();
			event.stopPropagation();
			ondelete();
		} else if (onclear && event.key === "Escape" && selection?.size) {
			event.preventDefault();
			event.stopPropagation();
			onclear();
		} else if (node.dir && ((event.key === "ArrowRight" && !node.open) || (event.key === "ArrowLeft" && node.open))) {
			event.preventDefault();
			ontoggle(node.path);
		}
	}

	/** The row a "More" button belongs to: the menu hangs off the row, as it does for a right-click. */
	const rowOf = (button: HTMLElement): HTMLElement => button.closest("[data-file-row]")?.querySelector<HTMLElement>("[role=treeitem]") ?? button;

	function contextmenu(event: MouseEvent, node: FileTreeNode) {
		if (!onmenu) return;
		event.preventDefault();
		onmenu(node, event.currentTarget as HTMLElement);
	}

	const action = $derived(
		cx(
			"grid h-[20px] min-w-[20px] flex-none place-items-center rounded-[5px] border px-[4px] font-sans text-[12px] leading-none",
			paper ? "border-paper-line-3 bg-paper-white text-ink-3 hover:bg-paper" : "border-line-3 bg-surface-3 text-fg-2 hover:bg-hover-3",
		),
	);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="flex min-w-0 flex-col font-mono text-[12px]" role="tree" aria-label={label} aria-multiselectable={selection ? true : undefined} tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=treeitem]")}>
	{#each nodes as node (node.path)}
		{@const current = (!node.dir && node.path === selected) || !!selection?.has(node.path)}
		<div class="group relative flex min-w-0" data-file-row={node.path} data-dir={node.dir ? "true" : undefined}>
			<button
				type="button"
				role="treeitem"
				aria-selected={current}
				aria-expanded={node.dir ? (node.open ?? true) : undefined}
				aria-level={node.depth + 1}
				tabindex={node.path === tabStop ? 0 : -1}
				data-row-draggable={onrowpointerdown && !node.dir ? "" : undefined}
				class={cx(
					"flex min-w-0 flex-1 items-center gap-[6px] rounded-[6px] border-none py-[5px] pr-[8px] text-left leading-[1.5] outline-none",
					// A row that can be dragged: a long press on a phone starts the drag, not a text selection.
					onrowpointerdown && !node.dir && "select-none [-webkit-touch-callout:none]",
					// Room for the buttons that lie over the end of the row while it is pointed at.
					onadd && !node.dir && onmenu ? ROOM[2] : (onadd && !node.dir) || onmenu ? ROOM[1] : "",
					paper
						? cx(current ? "bg-paper-selected" : "bg-transparent hover:bg-paper-fill/60 focus-visible:bg-paper-fill/60", node.dir ? "text-ink-5" : "text-ink")
						: cx(current ? "bg-accent/16" : "bg-transparent hover:bg-white/4 focus-visible:bg-white/8", node.dir ? "text-fg-3" : "text-fg-2"),
				)}
				style="padding-left:{8 + node.depth * 14}px"
				title={node.path}
				data-picked={selection?.has(node.path) ? "" : undefined}
				onclick={(event) => activate(node, event)}
				onkeydown={(event) => keydown(event, node)}
				oncontextmenu={(event) => contextmenu(event, node)}
				onpointerdown={(event) => !node.dir && !picking(event) && onrowpointerdown?.(node, event)}
			>
				{#if node.dir}
					<Icon name={node.open ? "chevron-down" : "chevron-right"} size={10} class="flex-none" />
				{/if}
				<span class="min-w-0 flex-1 truncate">{node.name}</span>
				{#if node.onCanvas}
					<span class={cx("h-[5px] w-[5px] flex-none rounded-full", paper ? "bg-paper-check" : "bg-accent")} title="On the canvas"></span>
				{/if}
				{#if node.badge}
					<span class={cx("flex-none rounded-[4px] px-[5px] py-[1px] font-mono text-[9px] font-semibold text-white", BADGES[node.badge])} title={BADGE_LABELS[node.badge]}>{node.badge}</span>
				{/if}
			</button>
			{#if (onadd && !node.dir) || onmenu}
				<!-- Over the end of the row; always there where nothing can hover. -->
				<span
					class={cx(
						"absolute inset-y-0 right-[3px] flex items-center gap-[3px] pl-[6px] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
						busy === node.path && "opacity-100",
					)}
				>
					{#if onadd && !node.dir}
						<button type="button" tabindex="-1" class={action} title="Add to canvas (⌘/Ctrl+Enter)" aria-label={`Add ${node.name} to canvas`} disabled={busy === node.path} onclick={() => onadd(node.path)}>
							{busy === node.path ? "…" : "+"}
						</button>
					{/if}
					{#if onmenu}
						<button
							type="button"
							tabindex="-1"
							class={action}
							title="More"
							aria-label={`More for ${node.name}`}
							aria-haspopup="menu"
							onclick={(event) => onmenu(node, rowOf(event.currentTarget))}
						>
							⋯
						</button>
					{/if}
				</span>
			{/if}
		</div>
	{/each}
</div>
