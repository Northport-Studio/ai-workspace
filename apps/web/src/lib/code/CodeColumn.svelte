<script lang="ts" module>
	export interface CodeTreeRow {
		path: string;
		name: string;
		depth: number;
		dir: boolean;
		open?: boolean;
		/** Git's letter for a changed file. */
		badge?: "A" | "M" | "D" | "C";
		/** A folder holding changed files. */
		changed?: boolean;
		/** What the row says instead of its file name: a canvas note's title for `canvas/blk_….md`. */
		title?: string;
	}

	/** One worktree of the item the Code app was opened for (`?item=`), stacked in the column. */
	export interface ItemWorktree {
		/** Its root's key (`worktree:<project>:<repo>`). */
		key: string;
		repo: string;
		branch: string;
		/** Files changed in it; null while that is not known. */
		changed: number | null;
	}

	/** What a file or folder of the tree offers on a right-click. */
	export type RowAction = "open" | "split" | "compare" | "files" | "copy-path" | "copy-link";

	/** The item the column is showing the worktrees of. */
	export interface ColumnItem {
		key: string;
		worktrees: ItemWorktree[];
		/** Repositories of the project without a worktree in the item yet: "Add a worktree from another repo". */
		addable: { id: string; label: string }[];
		/** The item's own folder (`SHED-41.item`) in Files. */
		folder: { href: string; name: string; path: string } | null;
		adding: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The Code app's column (plan A17): the roots the project has code in (its home, worktrees, reference clones), the
	 * tree of the one picked with git's letters (`.p-change-st`) on changed files and a dot on folders that hold some,
	 * and at the foot the Changes count with a commit message and Commit. Stateless: rows in, picks out.
	 */
	import { Button, Icon, IconButton, Menu, MenuDivider, MenuItem, SidebarGroup, SidebarItem, Spinner } from "@yard/shared/ui";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import { changeClass, type CodeRootOption, type WorktreeRef } from "./code-app.svelte.ts";
	import type { WorktreeAction } from "./worktree-actions.svelte.ts";
	import { fileIcon } from "#lib/files/repo-nodes.ts";

	interface Props {
		roots: CodeRootOption[];
		root: string;
		rootHref: (key: string) => string;
		rows: CodeTreeRow[];
		loading: boolean;
		error?: string | null;
		/** The file on screen. */
		active: string | null;
		/** Changed files under the root. */
		changes: number;
		/** Overrides the count's text, e.g. "5 files in 2 repos" for a worktree's project (plan A18). */
		changesText?: string;
		/** Off for a reference clone. */
		canCommit: boolean;
		message: string;
		committing: boolean;
		ontoggle: (path: string) => void;
		onopen: (path: string) => void;
		onmessage: (value: string) => void;
		oncommit: () => void;
		/** A worktree's menu: Rename branch or Remove worktree. Without it the worktrees have no menu. */
		onworktree?: (action: WorktreeAction, worktree: WorktreeRef) => void;
		/** Opened for an item: its worktrees stacked, the branch switcher and the item's folder instead of every root. */
		item?: ColumnItem | null;
		/** Go to another root (the branch switcher). */
		onroot?: (key: string) => void;
		/** Give the item's project a worktree of this repository. */
		onaddworktree?: (repoId: string) => void;
		/** What a right-click on a file or folder offers; without it the browser's own menu opens. */
		onrow?: (action: RowAction, row: CodeTreeRow) => void;
		/** Changed files can be compared with the base branch (a worktree). */
		canCompare?: boolean;
		/** Drawn in the shell's sidebar, which scrolls it and gives it its ground: no column of its own. */
		inShell?: boolean;
	}

	let { roots, root, rootHref, rows, loading, error = null, active, changes, changesText, canCommit, message, committing, ontoggle, onopen, onmessage, oncommit, onworktree, item = null, onroot, onaddworktree, onrow, canCompare = false, inShell = false }: Props = $props();

	let menu = $state<{ key: string; anchor: HTMLElement } | null>(null); // ui-state: the worktree whose ⋯ menu is open
	let switcher = $state<HTMLElement | null>(null); // ui-state: the branch row whose worktree switcher is open
	let adder = $state<HTMLElement | null>(null); // ui-state: the + whose "add a worktree" menu is open
	let context = $state<{ row: CodeTreeRow; el: HTMLElement; point: MenuPoint | null } | null>(null); // ui-state: the row that was right-clicked, and where

	function oncontextmenu(event: MouseEvent) {
		if (!onrow) return;
		const el = (event.target as Element | null)?.closest<HTMLElement>("[data-code-row]");
		const row = el && rows.find((r) => r.path === el.dataset.codeRow);
		const at = row ? contextMenuAt(event) : null;
		if (el && row && at) context = { row, el, point: at.point ?? null };
	}
	function pick(action: RowAction) {
		if (context) onrow?.(action, context.row);
		context = null;
	}
	const inItem = $derived(item ? item.worktrees.some((w) => w.key === root) : false);
	const menuWorktree = $derived(menu ? (roots.find((r) => r.key === menu!.key)?.worktree ?? null) : null);

	const GROUPS: { id: CodeRootOption["group"]; label: string }[] = [
		{ id: "home", label: "Code" },
		{ id: "worktrees", label: "Worktrees" },
		{ id: "repos", label: "Reference clones" },
	];
	const current = $derived(roots.find((r) => r.key === root) ?? null);
	const LETTER = { A: "A", M: "M", D: "D", C: "U" } as const;
</script>

{#snippet fileRows(offset: number)}
	{#if loading && !rows.length}
		<div class="wait"><Spinner size={16} /></div>
	{:else if error}
		<p class="p-sm p-c3 none">{error}</p>
	{:else if !rows.length}
		<p class="p-sm p-c3 none">No files here yet.</p>
	{/if}
	{#each rows as row (row.path)}
		<button
			type="button"
			class={["p-row", row.path === active && "is-selected", context?.row.path === row.path && "is-context"]}
			role="treeitem"
			aria-selected={row.path === active}
			aria-expanded={row.dir ? !!row.open : undefined}
			style="--lvl:{row.depth + offset}"
			title={row.title ? row.name : undefined}
			data-code-row={row.path}
			onclick={() => (row.dir ? ontoggle(row.path) : onopen(row.path))}
		>
			<span class="p-tw">{#if row.dir}<Icon name="chevron-right" class="p-i" />{/if}</span>
			<Icon name={row.dir ? (row.open ? "folder-open" : "folder") : row.title ? "sticky-note" : fileIcon(row.name)} class="p-i" />
			<span class="p-row-title">{row.title ?? row.name.replace(/\/$/, "")}</span>
			{#if row.badge}
				<span class={["p-change-st", changeClass(row.badge)]} title={row.badge === "C" ? "Conflict" : undefined} data-git={row.badge}>{LETTER[row.badge]}</span>
			{:else if row.changed}
				<span class="dot" aria-label="Has changes" data-git-folder></span>
			{/if}
		</button>
	{/each}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the menu is the rows': each is a button, and the menu key opens it there) -->
<nav class={["code-col", inShell && "in-shell"]} aria-label="Code" data-code-column data-code-item={item?.key} {oncontextmenu}>
	{#if item}
		{@const it = item}
		<div class="p-side-label" data-code-item-worktrees>
			Worktrees of {it.key}<span class="p-c3">{it.worktrees.length}</span>
			{#if onaddworktree}
				<IconButton label="Add a worktree from another repo" size={20} haspopup="menu" expanded={!!adder} disabled={it.adding || !it.addable.length} onclick={(e) => (adder = e.currentTarget as HTMLElement)} data-code-add-worktree><Icon name="plus" size="sm" /></IconButton>
			{/if}
		</div>
		<div class="p-tree tree" role="tree" aria-label="Worktrees and files" data-code-tree>
			{#each it.worktrees as wt (wt.key)}
				{@const open = wt.key === root}
				<a class="p-row" href={rootHref(wt.key)} aria-expanded={open} aria-current={open ? "location" : undefined} style="--lvl:0" data-code-worktree={wt.key}>
					<span class="p-tw"><Icon name="chevron-right" class="p-i" /></span>
					<Icon name="folder-git-2" class="p-i" />
					<span class="p-row-title">{wt.repo}</span>
					{#if wt.changed}<span class="p-c3 p-sm">{wt.changed} changed</span>{/if}
				</a>
				{#if open}
					<div class="p-tree-group">
						<button type="button" class="p-row p-ce-wt" style="--lvl:0.6" aria-haspopup="menu" aria-expanded={!!switcher} title="Switch worktree" onclick={(e) => (switcher = e.currentTarget as HTMLElement)} data-code-branch>
							<span class="p-tw"></span><Icon name="git-branch" class="p-i" /><span class="p-row-title">{wt.branch}</span>
						</button>
						{@render fileRows(1)}
					</div>
				{/if}
			{/each}
			{#if !inItem}
				<div class="p-row" aria-expanded="true" style="--lvl:0"><span class="p-tw"><Icon name="chevron-right" class="p-i" /></span><Icon name="folder" class="p-i" /><span class="p-row-title">{current?.label ?? "Project files"}</span></div>
				<div class="p-tree-group">{@render fileRows(1)}</div>
			{/if}
		</div>
		{#if switcher}
			<Menu anchor={switcher} placement="bottom-start" label="Worktrees of {it.key}" onclose={() => (switcher = null)} data={{ "data-code-worktree-switcher": "" }}>
				<div class="p-mhead">Worktrees of {it.key}</div>
				{#each it.worktrees as wt (wt.key)}
					<MenuItem icon="git-branch" checked={wt.key === root} onselect={() => onroot?.(wt.key)}>{wt.repo} @ {wt.branch}</MenuItem>
				{/each}
				{#if onaddworktree && it.addable.length}
					<MenuDivider />
					<MenuItem icon="plus" onselect={() => (adder = switcher)}>Add a worktree from another repo…</MenuItem>
				{/if}
			</Menu>
		{/if}
		{#if adder && onaddworktree}
			<Menu anchor={adder} placement="bottom-end" label="Add a worktree from another repo" onclose={() => (adder = null)} data={{ "data-code-add-worktree-menu": "" }}>
				<div class="p-mhead">Add a worktree to {it.key}</div>
				{#each it.addable as repo (repo.id)}
					<MenuItem icon="folder-git-2" onselect={() => onaddworktree(repo.id)}>{repo.label}</MenuItem>
				{/each}
			</Menu>
		{/if}
	{:else}
	<div class="roots">
		{#each GROUPS as group (group.id)}
			{@const items = roots.filter((r) => r.group === group.id)}
			{#if items.length}
				<SidebarGroup label={group.label}>
					{#each items as option (option.key)}
						{#if option.worktree && onworktree}
							<div class="wt" data-code-worktree={option.key}>
								<SidebarItem label={option.label} icon={option.icon} href={rootHref(option.key)} active={option.key === root} />
								<IconButton label="{option.label} worktree" size={20} haspopup="menu" expanded={menu?.key === option.key} class="wt-more" onclick={(e) => (menu = { key: option.key, anchor: e.currentTarget as HTMLElement })} data-code-worktree-menu={option.key}>
									<Icon name="ellipsis" size="sm" />
								</IconButton>
							</div>
						{:else}
							<SidebarItem label={option.label} icon={option.icon} href={rootHref(option.key)} active={option.key === root} />
						{/if}
					{/each}
				</SidebarGroup>
			{/if}
		{/each}
		{#if menu && menuWorktree && onworktree}
			{@const wt = menuWorktree}
			<Menu anchor={menu.anchor} placement="bottom-end" label="{wt.title} · {wt.repo}" onclose={() => (menu = null)} data={{ "data-code-worktree-actions": menu.key }}>
				<MenuItem icon="pencil" disabled={wt.pushed} hint={wt.pushed ? "Pushed" : undefined} onselect={() => onworktree("rename", wt)}>Rename branch…</MenuItem>
				<MenuItem icon="trash-2" tone="danger" onselect={() => onworktree("remove", wt)}>Remove worktree…</MenuItem>
			</Menu>
		{/if}
	</div>
	<div class="p-mhead head"><span class="p-mono">{current?.sub ?? "~"}</span>{#if current?.readOnly}<span class="p-c3">· read-only</span>{/if}</div>
	<div class="p-tree tree" role="tree" aria-label="Files" data-code-tree>
		{@render fileRows(0)}
	</div>
	{/if}
	<div class="foot" data-code-changes={changes}>
		<div class="changes p-sm"><Icon name="git-commit-horizontal" class="p-i" /><span>Changes</span><span class="p-num p-c3">{changesText ?? `${changes} ${changes === 1 ? "file" : "files"}`}</span></div>
		{#if canCommit && (changes || message)}
			<textarea class="msg p-sm" rows="2" placeholder="Commit message" aria-label="Commit message" value={message} oninput={(e) => onmessage(e.currentTarget.value)} onkeydown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && oncommit()}></textarea>
			<Button class="commit" variant="primary" size="sm" disabled={!changes || !message.trim()} loading={committing} onclick={oncommit}>Commit</Button>
		{/if}
		{#if item?.folder}
			<SidebarItem label="Open folder" icon="folder-tree" href={item.folder.href} count={item.folder.name} title="Open {item.folder.path} in Files" data-code-item-folder />
		{/if}
	</div>
</nav>

{#if context}
	{@const row = context.row}
	<Menu anchor={context.el} point={context.point} label={row.name} class="p-ctx" data={{ "data-code-row-menu": row.path }} onclose={() => (context = null)}>
		{#if !row.dir}
			<MenuItem icon="file" onselect={() => pick("open")}>Open</MenuItem>
			<MenuItem icon="columns-2" onselect={() => pick("split")}>Open to the side</MenuItem>
			{#if canCompare && row.badge}<MenuItem icon="git-compare" onselect={() => pick("compare")}>Show its changes</MenuItem>{/if}
			<MenuDivider />
		{/if}
		<MenuItem icon="folder-tree" onselect={() => pick("files")}>Show in Files</MenuItem>
		<MenuItem icon="copy" onselect={() => pick("copy-path")}>Copy path</MenuItem>
		{#if !row.dir}<MenuItem icon="link" onselect={() => pick("copy-link")}>Copy link</MenuItem>{/if}
	</Menu>
{/if}

<style>
	/* In the sidebar: as long as its tree is, with the commit box held at the foot of the view. */
	.code-col.in-shell {
		flex: 1 0 auto;
		border-right: 0;
		background: none;
	}
	.in-shell .roots {
		max-height: none;
		padding: 0 0 var(--s2);
	}
	.in-shell .tree {
		flex: 1 0 auto;
		overflow: visible;
	}
	.in-shell .foot {
		position: sticky;
		bottom: 0;
		background: var(--panel);
	}
	.tree .p-row.is-context {
		background: var(--hover);
	}
	.code-col {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.roots {
		flex: none;
		max-height: 40%;
		overflow: auto;
		padding: var(--s2) var(--s1);
		border-bottom: 1px solid var(--line);
	}
	.wt {
		position: relative;
	}
	.wt :global(.p-nav-item) {
		padding-right: 26px;
	}
	.wt :global(.wt-more) {
		position: absolute;
		top: 50%;
		right: 2px;
		transform: translateY(-50%);
		opacity: 0;
	}
	.wt:hover :global(.wt-more),
	.wt:focus-within :global(.wt-more),
	.wt :global(.wt-more[aria-expanded="true"]) {
		opacity: 1;
	}
	.head {
		display: flex;
		gap: var(--s1);
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.tree {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding-bottom: var(--s2);
	}
	.tree .p-row {
		all: unset;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		height: var(--row-list);
		padding: 0 var(--s2) 0 calc(6px + var(--lvl, 0) * 14px);
		cursor: default;
	}
	.tree .p-ce-wt {
		color: var(--text-2);
		cursor: pointer;
	}
	.tree a.p-row {
		color: var(--text);
	}
	.tree .p-row:hover {
		background: var(--hover);
	}
	.tree .p-row.is-selected {
		background: var(--select-soft);
	}
	.tree .p-row-title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dot {
		width: 6px;
		height: 6px;
		margin: 0 4px;
		border-radius: 50%;
		background: var(--gm-mod);
		flex: none;
	}
	.wait {
		display: grid;
		place-items: center;
		padding: var(--s4);
	}
	.none {
		margin: 0;
		padding: var(--s2) var(--s3);
	}
	.foot {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-top: 1px solid var(--line);
	}
	/* A primary is a touch target on a phone. */
	@media (max-width: 767px) {
		.foot :global(.commit) {
			min-height: var(--row-touch);
		}
	}
	.changes {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.changes .p-num {
		margin-left: auto;
	}
	.msg {
		resize: none;
		padding: var(--s1) var(--s2);
		border: 0;
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
		background: var(--bg);
		color: var(--text);
		font: inherit;
	}
	.msg:focus {
		outline: none;
		box-shadow: inset 0 0 0 1px var(--accent);
	}
</style>
