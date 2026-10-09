<script lang="ts" module>
	/** One row of the repository's top level, shown when the block is tall enough to have room for it. */
	export interface RepoBlockRow {
		path: string;
		name: string;
		dir: boolean;
		/** Has a highlight (filled star). */
		highlighted?: boolean;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** `owner/name`. */
		name: string;
		branch: string;
		/** Number of highlights set in the explorer. */
		highlights: number;
		/** Number of project worktrees made from this repo. */
		worktrees: number;
		/** The runner is cloning or fetching. */
		syncing?: boolean;
		/** What `syncing` says: `Cloning…` (the default) or `Fetching…`. */
		syncLabel?: string;
		/** Clone or fetch error, or the runner being offline, shown instead of the branch line. */
		error?: string | null;
		/** Under the error: when it happened and when it was last checked, e.g. "2m ago, checked just now". */
		errorDetail?: string | null;
		/**
		 * The branch name was pressed: it is then a small dropdown button, and the branch list hangs from `anchor`.
		 * Without it the branch is plain text.
		 */
		onbranch?: (anchor: HTMLElement) => void;
		/** The dropdown cannot be opened (the canvas is read-only, the runner is offline). */
		branchDisabled?: boolean;
		/** The branch list is open. */
		branchOpen?: boolean;
		/** The branch the runner is checking out right now. */
		switching?: string | null;
		/** Files and folders at the top of the repository. Given for a block with a height of its own: the list takes the room and scrolls. */
		rows?: RepoBlockRow[];
		/** Shown in place of the rows while there are none: `Loading files…`, or why they could not be listed. */
		rowsNote?: string;
		/** After the branch: how the repository can be used here. */
		note?: string;
		/** A reference repository, read-only in the workspace: a lock in the header. */
		locked?: boolean;
		/** The test baseline of the workspace's branch: `Baseline a1b2c3d, 2h old, 14 failing`. None without a test config. */
		baseline?: { text: string; tone: "plain" | "warn" | "busy" } | null;
		onexplore: () => void;
		/** What a new project gets of this repository: its own worktree (a branch and pull request), or read access only. Left out where it cannot be changed. */
		onmode?: (mode: "worktree" | "readonly") => void;
		modeBusy?: boolean;
	}

	let { name, branch, highlights, worktrees, syncing = false, syncLabel = "Cloning…", error = null, errorDetail = null, onbranch, branchDisabled = false, branchOpen = false, switching = null, rows, rowsNote, note = "read-only here; edit it in a project", locked = false, baseline = null, onexplore, onmode, modeBusy = false }: Props = $props();
</script>

<div class="relative flex h-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
	<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
		<Tag>Repository</Tag>
		<span class="min-w-0 flex-1 truncate font-mono text-small font-medium text-fg">{name}</span>
		{#if locked}<span class="sr-only" data-repo-locked>Read-only in this workspace</span>{/if}
	</div>
	<div class="flex flex-none flex-col gap-1 px-3 py-2 text-small text-fg-muted">
		{#if error}
			<span class="break-words text-danger-text" role="status" data-repo-error>{error}</span>
			{#if errorDetail}<span class="text-fg-muted" data-repo-error-detail>{errorDetail}</span>{/if}
		{:else if syncing}
			<span class="flex items-center gap-2" role="status" data-repo-syncing><Spinner size={14} />{syncLabel}</span>
		{:else if switching}
			<span class="flex items-center gap-2" role="status" data-repo-switching={switching}><Spinner size={14} /><span class="min-w-0 truncate">Checking out <span class="font-mono">{switching}</span>…</span></span>
		{:else}
			<span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
				{#if onbranch}
					<!-- Like the button below, the block can still be picked up by it: a press that travels moves the block, one that does not opens the list. -->
					<button
						type="button"
						data-repo-branch={branch}
						disabled={branchDisabled}
						aria-haspopup="listbox"
						aria-expanded={branchOpen}
						aria-label="Branch: {branch}"
						title={branchDisabled ? "The branch cannot be changed while the canvas is read-only" : "Choose the branch the workspace reads"}
						class={cx(
							"-ml-1.5 flex min-h-6 max-w-full items-center gap-1 rounded-control border border-line-strong px-1.5 font-mono text-small text-fg transition-colors duration-150 hover:bg-surface-hover disabled:border-transparent disabled:text-fg-muted disabled:hover:bg-transparent",
							branchOpen ? "bg-surface-active" : "bg-transparent",
						)}
						onclick={(event) => onbranch(event.currentTarget)}
					>
						<span class="min-w-0 truncate">{branch}</span>
						{#if !branchDisabled}<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />{/if}
					</button>
				{:else}
					<span class="min-w-0 truncate font-mono">{branch}</span>
				{/if}
				{#if onmode}
					<!-- What new projects get: the workspace repository's read-only setting, as a choice. -->
				<div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="New projects get" data-repo-mode={locked ? "readonly" : "worktree"} style="width:100%">
				<span class="text-small text-fg-muted">New projects get</span>
				<span class="flex rounded-control border border-line-strong p-0.5">
				{#each [["worktree", "Worktree", "branch"], ["readonly", "Read-only", "lock"]] as const as [value, label, icon] (value)}
				{@const on = (value === "readonly") === locked}
				<button
				type="button"
				role="radio"
				aria-checked={on}
				disabled={!onmode || modeBusy}
				title={value === "worktree" ? "A project gets its own branch and pull request" : "The agent may read and search it, never change it"}
				class={cx("flex h-7 items-center gap-1 rounded-control border-none px-2 text-small font-medium transition-colors duration-150", on ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted enabled:hover:text-fg")}
				onclick={() => !on && onmode?.(value)}
				>
				<Icon name={icon} size={14} />{label}
				</button>
				{/each}
				</span>
				</div>
				{:else if note}<span data-repo-note>{note}</span>{/if}
			</span>
		{/if}
		<span>{highlights} {highlights === 1 ? "highlight" : "highlights"}, {worktrees} project {worktrees === 1 ? "worktree" : "worktrees"}</span>
		{#if baseline}
			<span class={cx("flex min-w-0 items-center gap-2", baseline.tone === "warn" ? "text-warn-text" : "text-fg-muted")} title={baseline.text} data-repo-baseline={baseline.tone}>
				{#if baseline.tone === "busy"}<Spinner size={14} />{/if}<span class="min-w-0 truncate">{baseline.text}</span>
			</span>
		{/if}
	</div>
	{#if rows}
		<!-- Focusable so the keyboard can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label="Files in {name}" tabindex="0" data-scroll class="mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-control border border-line bg-bg-subtle px-1.5 py-1 font-mono text-small">
			{#each rows as row (row.path)}
				<span class={cx("flex flex-none items-center gap-1.5", row.dir ? "text-fg-muted" : "text-fg")}>
					{#if row.highlighted}<span class="w-4 flex-none text-center font-sans text-small text-warn-text" title="Highlighted">★</span>{:else}<Icon name={row.dir ? "folder" : "file"} size={14} class="w-4 flex-none text-fg-muted" />{/if}
					<span class="min-w-0 flex-1 truncate">{row.name}{row.dir ? "/" : ""}</span>
				</span>
			{:else}
				<span class="px-1 font-sans text-small text-fg-muted">{rowsNote ?? "No files"}</span>
			{/each}
		</div>
	{/if}
	<!-- Not `disabled` while cloning: a disabled button swallows the press, and the block must still move by it. -->
	<div class="flex-none px-3 pb-3">
		<button
			type="button"
			aria-disabled={syncing}
			class={cx("inline-flex h-8 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg transition-colors duration-150", syncing ? "cursor-grab opacity-50" : "hover:bg-surface-hover")}
			onclick={() => {
				if (!syncing) onexplore();
			}}
		>
			<Icon name="expand" size={16} class="flex-none text-fg-muted" />Explore &amp; extract files
		</button>
	</div>
</div>
