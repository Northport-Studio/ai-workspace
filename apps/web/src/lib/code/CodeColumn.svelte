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
	}
</script>

<script lang="ts">
	/*
	 * The Code app's column (plan A17): the roots the project has code in (its home, worktrees, reference clones), the
	 * tree of the one picked with git's letters (`.p-change-st`) on changed files and a dot on folders that hold some,
	 * and at the foot the Changes count with a commit message and Commit. Stateless: rows in, picks out.
	 */
	import { Button, Icon, SidebarGroup, SidebarItem, Spinner } from "@yard/shared/ui";
	import { changeClass, type CodeRootOption } from "./code-app.svelte.ts";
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
	}

	let { roots, root, rootHref, rows, loading, error = null, active, changes, changesText, canCommit, message, committing, ontoggle, onopen, onmessage, oncommit }: Props = $props();

	const GROUPS: { id: CodeRootOption["group"]; label: string }[] = [
		{ id: "home", label: "Code" },
		{ id: "worktrees", label: "Worktrees" },
		{ id: "repos", label: "Reference clones" },
	];
	const current = $derived(roots.find((r) => r.key === root) ?? null);
	const LETTER = { A: "A", M: "M", D: "D", C: "U" } as const;
</script>

<nav class="code-col" aria-label="Code" data-code-column>
	<div class="roots">
		{#each GROUPS as group (group.id)}
			{@const items = roots.filter((r) => r.group === group.id)}
			{#if items.length}
				<SidebarGroup label={group.label}>
					{#each items as option (option.key)}
						<SidebarItem label={option.label} icon={option.icon} href={rootHref(option.key)} active={option.key === root} />
					{/each}
				</SidebarGroup>
			{/if}
		{/each}
	</div>
	<div class="p-mhead head"><span class="p-mono">{current?.sub ?? "~"}</span>{#if current?.readOnly}<span class="p-c3">· read-only</span>{/if}</div>
	<div class="p-tree tree" role="tree" aria-label="Files" data-code-tree>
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
				class={["p-row", row.path === active && "is-selected"]}
				role="treeitem"
				aria-selected={row.path === active}
				aria-expanded={row.dir ? !!row.open : undefined}
				style="--lvl:{row.depth}"
				data-code-row={row.path}
				onclick={() => (row.dir ? ontoggle(row.path) : onopen(row.path))}
			>
				<span class="p-tw">{#if row.dir}<Icon name="chevron-right" class="p-i" />{/if}</span>
				<Icon name={row.dir ? (row.open ? "folder-open" : "folder") : fileIcon(row.name)} class="p-i" />
				<span class="p-row-title">{row.name.replace(/\/$/, "")}</span>
				{#if row.badge}
					<span class={["p-change-st", changeClass(row.badge)]} title={row.badge === "C" ? "Conflict" : undefined} data-git={row.badge}>{LETTER[row.badge]}</span>
				{:else if row.changed}
					<span class="dot" aria-label="Has changes" data-git-folder></span>
				{/if}
			</button>
		{/each}
	</div>
	<div class="foot" data-code-changes={changes}>
		<div class="changes p-sm"><Icon name="git-commit-horizontal" class="p-i" /><span>Changes</span><span class="p-num p-c3">{changesText ?? `${changes} ${changes === 1 ? "file" : "files"}`}</span></div>
		{#if canCommit}
			<textarea class="msg p-sm" rows="2" placeholder="Commit message" aria-label="Commit message" value={message} oninput={(e) => onmessage(e.currentTarget.value)} onkeydown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && oncommit()}></textarea>
			<Button variant="primary" size="sm" disabled={!changes || !message.trim()} loading={committing} onclick={oncommit}>Commit</Button>
		{/if}
	</div>
</nav>

<style>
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
