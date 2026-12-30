<script lang="ts" module>
	import type { IconName } from "../icons.ts";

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
		/** With `icons`: the row's icon, when it is not the folder or the file one (a repository at the top of its files). */
		icon?: IconName;
		/** A quiet word at the end of the row: how many files a folder holds, the branch a repository is read at. */
		meta?: string;
		/** A line of the tree that is not a file ("Listing files…", why a folder could not be listed): said, not picked. */
		note?: "plain" | "error";
		/** A small tag at the end of the row, for what the row is: a board's folder, a read-only repository. */
		tag?: string;
		/** The person pinned it to the sidebar: a pin icon at the end of the row. */
		pinned?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * A file tree with what can be done to a row: open it, put it on the canvas,
	 * and a menu for the rest. On paper in the Files views, dark in the sidebar.
	 * With `icons` every row says what it is (a folder, a file, a repository), as
	 * on the workspace's Files page.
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
		/** Rows carry an icon and keep the chevron's place free on files, so names line up; folders are named in the interface face. */
		icons?: boolean;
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
		/** The pointer rests on a file row (its row element), or left it (`null`): the caller may show a preview beside it. */
		onhover?: (node: FileTreeNode, row: HTMLElement | null) => void;
		/** File rows get a pin button (pin or unpin); absent for someone who cannot change pins. */
		onpin?: (node: FileTreeNode) => void;
		/** File rows can be dragged (HTML drag and drop): the caller puts what the drag carries on `event.dataTransfer`. */
		ondragrow?: (node: FileTreeNode, event: DragEvent) => void;
	}

	let { nodes, selected = "", tone = "paper", label = "Files", icons = false, onselect, ontoggle, onadd, onmenu, onrowpointerdown, busy = null, selection, onpick, ondelete, onclear, onhover, ondragrow, onpin }: Props = $props();

	const BADGES = { A: "bg-ok-bg text-ok-text", M: "bg-warn-bg text-warn-text", D: "bg-danger-bg text-danger-text", C: "bg-danger-bg text-danger-text" };
	const BADGE_LABELS = { A: "Added", M: "Modified", D: "Deleted", C: "Conflict: two versions wait for a decision" };

	const ROOM = {
		1: "group-hover:pr-9 group-focus-within:pr-9 [@media(hover:none)]:pr-9",
		2: "group-hover:pr-16 group-focus-within:pr-16 [@media(hover:none)]:pr-16",
		3: "group-hover:pr-24 group-focus-within:pr-24 [@media(hover:none)]:pr-24",
	};

	/** The one row in the tab order: the selected file, or the first row. */
	const tabStop = $derived(nodes.some((n) => n.path === selected) ? selected : nodes.find((n) => !n.note)?.path);
	/** How far a level is set in: with icons the chevron and the icon take more room than a letter. */
	const step = $derived(icons ? 16 : 14);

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
			"grid h-6 min-w-6 flex-none place-items-center rounded-(--r-2) border border-line-strong bg-(--panel) font-sans text-(length:--text-sm)/(--lh) leading-none text-(--text-2) hover:bg-(--hover) hover:text-fg",
		),
	);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class={cx("flex min-w-0 flex-col text-(length:--text-sm)/(--lh)", icons ? "gap-0.5 font-sans" : "font-mono")} role="tree" aria-label={label} aria-multiselectable={selection ? true : undefined} tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=treeitem]")}>
	{#each nodes as node (node.path)}
		{@const current = (!node.dir && node.path === selected) || !!selection?.has(node.path)}
		{#if node.note}
			<p role="presentation" class={cx("m-0 py-1.5 pr-2 font-sans text-(length:--text-sm)/(--lh)", node.note === "error" ? "text-danger-text" : "text-(--text-2)")} style="padding-left:{8 + node.depth * step + (icons ? 22 : 0)}px" data-file-note={node.path}>{node.name}</p>
		{:else}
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
						"flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-(--r-2) border-none py-1 pr-2 text-left focus-visible:-outline-offset-2",
						// A row that can be dragged: a long press on a phone starts the drag, not a text selection.
						onrowpointerdown && !node.dir && "select-none [-webkit-touch-callout:none]",
						// Room for the buttons that lie over the end of the row while it is pointed at.
						(() => {
							const buttons = (onadd && !node.dir ? 1 : 0) + (onpin && !node.dir ? 1 : 0) + (onmenu ? 1 : 0);
							return buttons === 3 ? ROOM[3] : buttons === 2 ? ROOM[2] : buttons === 1 ? ROOM[1] : "";
						})(),
						current ? (icons ? "bg-(--press) font-medium" : "bg-accent-subtle") : "bg-transparent hover:bg-(--hover) focus-visible:bg-(--hover)",
						node.dir && !icons ? "text-(--text-2)" : "text-fg",
					)}
					style="padding-left:{8 + node.depth * step}px"
					title={node.path}
					data-picked={selection?.has(node.path) ? "" : undefined}
					onclick={(event) => activate(node, event)}
					onkeydown={(event) => keydown(event, node)}
					oncontextmenu={(event) => contextmenu(event, node)}
					onpointerdown={(event) => !node.dir && !picking(event) && onrowpointerdown?.(node, event)}
					draggable={ondragrow && !node.dir ? "true" : undefined}
					ondragstart={(event) => {
						if (!ondragrow || node.dir) return;
						onhover?.(node, null);
						ondragrow(node, event);
					}}
					onpointerenter={(event) => !node.dir && onhover?.(node, event.currentTarget)}
					onpointerleave={() => !node.dir && onhover?.(node, null)}
				>
					{#if icons}
						<span class="grid size-4 flex-none place-items-center text-(--text-2)">{#if node.dir}<Icon name={node.open ? "chevron-down" : "chevron-right"} size={14} />{/if}</span>
						<Icon name={node.icon ?? (node.dir ? "folder" : "file")} size={14} class="flex-none text-(--text-2)" />
					{:else if node.dir}
						<Icon name={node.open ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
					{/if}
					<span class={cx("min-w-0 flex-1 truncate", icons && !node.dir && "font-mono")}>{node.name}</span>
					{#if node.tag}
						<span class="flex-none rounded-(--r-2) border border-line px-1 font-sans text-(length:--text-sm)/(--lh) font-medium leading-4 text-(--text-2)" data-file-tag={node.tag}>{node.tag}</span>
					{/if}
					{#if node.meta}
						<span class="flex-none font-sans text-(length:--text-sm)/(--lh) font-normal text-(--text-2)">{node.meta}</span>
					{/if}
					{#if node.pinned}
						<span class="flex-none text-(--text-2)" title="Pinned" data-file-pinned><Icon name="pin" size={14} label="Pinned" /></span>
					{/if}
					{#if node.onCanvas}
						<span class="flex-none text-(--text-2)" title="On the canvas"><Icon name="frame" size={14} label="On the canvas" /></span>
					{/if}
					{#if node.badge}
						<span class={cx("flex-none rounded-(--r-2) px-1.5 font-mono text-(length:--text-sm)/(--lh) font-semibold", BADGES[node.badge])} title={BADGE_LABELS[node.badge]} aria-label={BADGE_LABELS[node.badge]}>{node.badge}</span>
					{/if}
				</button>
				{#if (onadd && !node.dir) || (onpin && !node.dir) || onmenu}
					<!-- Over the end of the row; always there where nothing can hover. For the pointer only: a tree holds only
					     tree items, and the keyboard reaches the same actions with ⌘/Ctrl+Enter and the menu key. -->
					<span
						aria-hidden="true"
						class={cx(
							"absolute inset-y-0 right-1 flex items-center gap-1 pl-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
							busy === node.path && "opacity-100",
						)}
					>
						{#if onadd && !node.dir}
							<button type="button" tabindex="-1" class={action} title="Add to canvas (⌘/Ctrl+Enter)" aria-label={`Add ${node.name} to canvas`} disabled={busy === node.path} onclick={() => onadd(node.path)}>
								<Icon name={busy === node.path ? "loader" : "plus"} size={14} />
							</button>
						{/if}
						{#if onpin && !node.dir}
							<button type="button" tabindex="-1" class={action} title={node.pinned ? "Unpin" : "Pin to the sidebar"} aria-label={`${node.pinned ? "Unpin" : "Pin"} ${node.name}`} aria-pressed={!!node.pinned} data-file-pin={node.path} onclick={() => onpin(node)}>
								<Icon name="pin" size={14} />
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
								<Icon name="ellipsis" size={14} />
							</button>
						{/if}
					</span>
				{/if}
			</div>
		{/if}
	{/each}
</div>
