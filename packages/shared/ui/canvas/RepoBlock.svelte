<script lang="ts" module>
	/** One row of the repository's top level, shown when the block is tall enough to have room for it. */
	export interface RepoBlockRow {
		path: string;
		name: string;
		dir: boolean;
		/** Has a highlight (filled star). */
		highlighted?: boolean;
	}

	/** A project working in a worktree of this repository. */
	export interface RepoBlockProject {
		/** The project's id, sent back by `onproject`. */
		id: string;
		title: string;
		/** The worktree's branch, `ctr/<slug>`. */
		branch: string;
		additions: number;
		deletions: number;
		/** Its pull request, once it has one. */
		pr?: { number: number; state: "open" | "closed" | "merged"; draft?: boolean } | null;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** `owner/name`. */
		name: string;
		branch: string;
		/** Number of highlights set in the explorer. */
		highlights: number;
		/** Short id of the commit the workspace has checked out. */
		head?: string | null;
		/** How fresh the copy is: "fetched 2m ago". */
		synced?: string | null;
		/** Open pull requests on GitHub; null while unknown. */
		pulls?: number | null;
		/** The open pull requests were asked for: the count is a button. */
		onpulls?: () => void;
		/** The projects with a worktree of this repository. */
		projects?: RepoBlockProject[];
		/** A project row was pressed. */
		onproject?: (id: string) => void;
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
		/** Files and folders at the top of the repository. Given for a block with a height of its own: the list takes the room left and scrolls. */
		rows?: RepoBlockRow[];
		/** Shown in place of the rows while there are none: `Loading files…`, or why they could not be listed. */
		rowsNote?: string;
		/** After the branch: how the repository can be used here. */
		note?: string;
		/** A reference repository, read-only in the workspace: new projects only read it. */
		locked?: boolean;
		/** The test baseline of the workspace's branch: `Baseline a1b2c3d, 2h old, 14 failing`. None without a test config. */
		baseline?: { text: string; tone: "plain" | "warn" | "busy" } | null;
		onexplore: () => void;
	}

	let {
		name,
		branch,
		highlights,
		head = null,
		synced = null,
		pulls = null,
		onpulls,
		projects = [],
		onproject,
		syncing = false,
		syncLabel = "Cloning…",
		error = null,
		errorDetail = null,
		onbranch,
		branchDisabled = false,
		branchOpen = false,
		switching = null,
		rows,
		rowsNote,
		note,
		locked = false,
		baseline = null,
		onexplore,
	}: Props = $props();

	const PR: Record<"open" | "draft" | "closed" | "merged", { label: string; tone: StatusTone }> = {
		open: { label: "Open", tone: "info" },
		draft: { label: "Draft", tone: "neutral" },
		merged: { label: "Merged", tone: "ok" },
		closed: { label: "Closed", tone: "neutral" },
	};
	const prOf = (pr: NonNullable<RepoBlockProject["pr"]>) => PR[pr.state === "open" && pr.draft ? "draft" : pr.state];
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
</script>

<div class="relative flex h-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
	<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
		<Tag>Repository</Tag>
		<span class="min-w-0 flex-1 truncate font-mono text-small font-medium text-fg">{name}</span>
		{#if locked}<span class="flex flex-none items-center text-fg-muted" title="Read-only in this workspace: new projects only read it" data-repo-locked><Icon name="lock" size={14} /><span class="sr-only">Read-only in this workspace</span></span>{/if}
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
			<!-- The branch the workspace reads, the commit it is at and how fresh that is. -->
			<span class="flex min-w-0 items-center gap-x-2" data-repo-mode={locked ? "readonly" : "worktree"}>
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
							"-ml-1.5 flex min-h-6 min-w-0 max-w-full items-center gap-1 rounded-control border border-line-strong px-1.5 font-mono text-small text-fg transition-colors duration-150 hover:bg-surface-hover disabled:border-transparent disabled:text-fg-muted disabled:hover:bg-transparent",
							branchOpen ? "bg-surface-active" : "bg-transparent",
						)}
						onclick={(event) => onbranch(event.currentTarget)}
					>
						<Icon name="branch" size={14} class="flex-none text-fg-muted" />
						<span class="min-w-0 truncate">{branch}</span>
						{#if !branchDisabled}<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />{/if}
					</button>
				{:else}
					<span class="flex min-w-0 items-center gap-1 font-mono text-fg"><Icon name="branch" size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate">{branch}</span></span>
				{/if}
				{#if head}<span class="flex-none font-mono" title="The commit the workspace has checked out" data-repo-head={head}>{head}</span>{/if}
				{#if synced}<span class="min-w-0 truncate" data-repo-synced>{synced}</span>{/if}
			</span>
			{#if note}<span data-repo-note>{note}</span>{/if}
		{/if}
		<span class="flex min-w-0 flex-wrap items-center gap-x-2">
			{#if onpulls}
				<!-- The count once it is known; until then the way to the list. -->
				<button type="button" class="-ml-1 flex h-6 items-center gap-1 rounded-control border-none bg-transparent px-1 text-small text-fg hover:bg-surface-hover" title="List the open pull requests" data-repo-pulls={pulls ?? ""} onclick={() => onpulls()}>
					<Icon name="pull-request" size={14} class="flex-none text-fg-muted" />{pulls === null ? "Pull requests" : plural(pulls, "open pull request")}
				</button>
			{:else if pulls !== null}
				<span class="flex items-center gap-1" data-repo-pulls={pulls}><Icon name="pull-request" size={14} class="flex-none" />{plural(pulls, "open pull request")}</span>
			{/if}
			<span>{plural(highlights, "highlight")}</span>
		</span>
		{#if baseline}
			<span class={cx("flex min-w-0 items-center gap-2", baseline.tone === "warn" ? "text-warn-text" : "text-fg-muted")} title={baseline.text} data-repo-baseline={baseline.tone}>
				{#if baseline.tone === "busy"}<Spinner size={14} />{/if}<span class="min-w-0 truncate">{baseline.text}</span>
			</span>
		{/if}
	</div>
	<!-- The projects working in a worktree of it: each with its branch, its changes and its pull request. -->
	<div class="flex max-h-[45%] flex-none flex-col px-2 pb-2" data-repo-projects={projects.length}>
		<span class="px-1 pb-1 text-small font-medium text-fg-muted">{projects.length ? plural(projects.length, "project worktree") : "No project worktrees yet"}</span>
		{#if projects.length}
			<ul class="m-0 flex min-h-0 list-none flex-col overflow-y-auto overscroll-contain p-0">
				{#each projects as project (project.id)}
					{@const pr = project.pr ? prOf(project.pr) : null}
					<li class="flex-none">
						<button
							type="button"
							aria-disabled={!onproject}
							class={cx("flex w-full min-w-0 flex-col gap-0.5 rounded-control border-none bg-transparent px-1 py-1 text-left text-small", onproject && "hover:bg-surface-hover")}
							title="Open {project.title}"
							data-repo-project={project.id}
							onclick={() => onproject?.(project.id)}
						>
							<span class="flex w-full min-w-0 items-center gap-2">
								<span class="min-w-0 flex-1 truncate font-medium text-fg">{project.title}</span>
								{#if project.pr && pr}<Status label="#{project.pr.number} {pr.label}" tone={pr.tone} icon="pull-request" title="Pull request #{project.pr.number}: {pr.label.toLowerCase()}" />{/if}
							</span>
							<span class="flex w-full min-w-0 items-center gap-2 text-fg-muted">
								<Icon name="branch" size={14} class="flex-none" />
								<span class="min-w-0 flex-1 truncate font-mono">{project.branch}</span>
								<span class="flex-none tabular-nums" title="{project.additions} lines added, {project.deletions} removed"><span class="text-ok-text">+{project.additions}</span> <span class="text-danger-text">−{project.deletions}</span></span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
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
