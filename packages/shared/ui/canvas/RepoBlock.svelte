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
	import Badge from "../Badge.svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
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
		/** What `syncing` says: `cloning…` (the default) or `fetching…`. */
		syncLabel?: string;
		/** Clone or fetch error, or the runner being offline, shown instead of the branch line. */
		error?: string | null;
		/** Under the error: when it happened and when it was last checked, e.g. "2m ago · checked just now". */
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
		/** The test baseline of the workspace's branch: `baseline a1b2c3d · 2h old · 14 failing`. None without a test config. */
		baseline?: { text: string; tone: "plain" | "warn" | "busy" } | null;
		onexplore: () => void;
	}

	let { name, branch, highlights, worktrees, syncing = false, syncLabel = "cloning…", error = null, errorDetail = null, onbranch, branchDisabled = false, branchOpen = false, switching = null, rows, rowsNote, note = "read-only here; edit it in a project", locked = false, baseline = null, onexplore }: Props = $props();
</script>

<div class="relative flex h-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
	<div class="flex flex-none items-center gap-[8px] border-b border-line px-[12px] py-[10px]">
		<Badge class="px-[5px]!">REPO</Badge>
		<span class="min-w-0 flex-1 truncate font-mono text-small">{name}</span>
		{#if locked}<span class="flex flex-none items-center gap-[4px] font-mono text-small text-warn-text" title="Read-only in this workspace: projects only read it" data-repo-locked><Icon name="lock" size={11} />read-only</span>{/if}
	</div>
	<div class="flex flex-none flex-col gap-[4px] px-[12px] py-[9px] font-mono text-small text-fg-muted">
		{#if error}
			<span class="break-words text-danger-text" role="status" data-repo-error>{error}</span>
			{#if errorDetail}<span class="text-fg-muted" data-repo-error-detail>{errorDetail}</span>{/if}
		{:else if syncing}
			<span class="flex items-center gap-[7px]" role="status" data-repo-syncing><Spinner size={10} />{syncLabel}</span>
		{:else if switching}
			<span class="flex items-center gap-[7px]" role="status" data-repo-switching={switching}><Spinner size={10} /><span class="min-w-0 truncate">checking out {switching}…</span></span>
		{:else}
			<span class="flex min-w-0 flex-wrap items-center gap-x-[5px] gap-y-[2px]">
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
							"-ml-[5px] flex max-w-full items-center gap-[4px] rounded-control border border-line-strong px-[5px] py-[1px] font-mono text-small text-fg hover:bg-surface-active disabled:border-transparent disabled:text-fg-muted disabled:hover:bg-transparent",
							branchOpen ? "bg-surface-active" : "bg-transparent",
							// The caret is decoration: generated, so it is not part of the block's text.
							!branchDisabled && "after:flex-none after:text-small after:text-fg-muted after:content-['▾']",
						)}
						onclick={(event) => onbranch(event.currentTarget)}
					>
						<span class="min-w-0 truncate">{branch}</span>
					</button>
				{:else}
					<span class="min-w-0 truncate">{branch}</span>
				{/if}
				{#if note}<span class="font-sans" data-repo-note>· {note}</span>{/if}
			</span>
		{/if}
		<span>{highlights} highlight(s) · {worktrees} project worktree(s)</span>
		{#if baseline}
			<span class={cx("flex min-w-0 items-center gap-[6px]", baseline.tone === "warn" ? "text-warn-text" : "text-fg-muted")} title={baseline.text} data-repo-baseline={baseline.tone}>
				{#if baseline.tone === "busy"}<Spinner size={10} />{/if}<span class="min-w-0 truncate">{baseline.text}</span>
			</span>
		{/if}
	</div>
	{#if rows}
		<div class="mx-[8px] mb-[9px] flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-panel border border-line bg-bg px-[6px] py-[5px] font-mono text-small">
			{#each rows as row (row.path)}
				<span class={cx("flex flex-none items-center gap-[6px]", row.dir ? "text-fg-muted" : "text-fg")}>
					<span class={cx("w-[12px] flex-none text-center font-sans text-small", row.highlighted ? "text-warn-text" : "text-fg-muted")} aria-hidden="true">{row.highlighted ? "★" : row.dir ? "▸" : "·"}</span>
					<span class="min-w-0 flex-1 truncate">{row.name}{row.dir ? "/" : ""}</span>
				</span>
			{:else}
				<span class="px-[4px] text-small text-fg-muted">{rowsNote ?? "No files"}</span>
			{/each}
		</div>
	{/if}
	<!-- Not `disabled` while cloning: a disabled button swallows the press, and the block must still move by it. -->
	<div class="flex-none px-[12px] pb-[11px]">
		<button
			type="button"
			aria-disabled={syncing}
			class={cx("rounded-control border border-line-strong bg-transparent px-[9px] py-[5px] text-small text-fg", syncing ? "cursor-grab opacity-50" : "hover:bg-surface-active")}
			onclick={() => {
				if (!syncing) onexplore();
			}}
		>
			Explore &amp; extract files ⤢
		</button>
	</div>
</div>
