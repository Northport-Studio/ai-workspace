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
		/** The worktree's branch, `<slug>`. Not shown on the block: the branch list tags it "in a project". */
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
	import { plural } from "../../src/format.ts";
	import { cx } from "../cx.ts";

	interface Props {
		/** `owner/name`. */
		name: string;
		/** The branch the board reads. */
		branch: string;
		/** The repository's default branch on GitHub. Given, a main branch other than it says so in a line. */
		defaultBranch?: string | null;
		/**
		 * The workspace's main branch of the repository: where projects start and where their pull requests go. The
		 * projects header names it. Default: `branch`, which it is on the workspace's canvas.
		 */
		mainBranch?: string | null;
		/** Short id of the commit the workspace has checked out. */
		head?: string | null;
		/** How fresh the copy is: "fetched 2m ago". */
		synced?: string | null;
		/** Open pull requests on GitHub; null while unknown. */
		pulls?: number | null;
		/** "Pull requests": the window listing them. Without it the button is left out. */
		onpulls?: () => void;
		/** The repository's branches; null while unknown. */
		branchCount?: number | null;
		/** "Branches": the window listing them, where a project can be started from one. Without it the button is left out. */
		onbranches?: () => void;
		/** "New project": the create-project dialog with this repository as context. Without it the button is left out. */
		onnewproject?: () => void;
		/** "Explore files": the explorer. */
		onexplore: () => void;
		/** The `⋯` button: the block's menu (the branch it reads, read-only, the test baseline), hanging from `anchor`. Without it there is no button. */
		onmenu?: (anchor: HTMLElement) => void;
		/** The block's menu is open. */
		menuOpen?: boolean;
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
		/** How many highlights the explorer has set. */
		highlights?: number;
	}

	let {
		name,
		branch,
		defaultBranch = null,
		mainBranch = null,
		head = null,
		synced = null,
		pulls = null,
		onpulls,
		branchCount = null,
		onbranches,
		onnewproject,
		onexplore,
		onmenu,
		menuOpen = false,
		projects = [],
		onproject,
		syncing = false,
		syncLabel = "Cloning…",
		error = null,
		errorDetail = null,
		switching = null,
		rows,
		rowsNote,
		note,
		locked = false,
		highlights = 0,
	}: Props = $props();

	const main = $derived(mainBranch ?? branch);
	/** The workspace keeps a main branch other than GitHub's default. */
	const offDefault = $derived(!!defaultBranch && main !== defaultBranch);
	const prTitle = (pr: NonNullable<RepoBlockProject["pr"]>) => `Pull request #${pr.number}: ${pr.state === "open" ? (pr.draft ? "draft" : "open") : pr.state}`;

	/** The quick actions, in the order of the 2×2 grid. */
	const buttons = $derived(
		[
			onnewproject && { id: "new-project", label: "New project", icon: "plus" as const, count: null, title: "Start a project on this repository", run: onnewproject },
			onpulls && { id: "pulls", label: "Pull requests", icon: "git-pull-request" as const, count: pulls, title: "List the open pull requests", run: onpulls },
			onbranches && { id: "branches", label: "Branches", icon: "git-branch" as const, count: branchCount, title: "List the branches and start a project from one", run: onbranches },
			{ id: "explore", label: "Explore files", icon: "folder" as const, count: null, title: "Explore the files and extract some onto the board", run: onexplore },
		].filter((button) => !!button),
	);
</script>

<div class="relative flex h-full flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" data-repo-block>
	<!-- The name has the whole header but the menu: a long `owner/name` is not cut short by a label. -->
	<div class={cx("flex flex-none items-center gap-2 py-1.5 pl-3", onmenu ? "pr-1.5" : "pr-3")}>
		<Icon name="book-marked" size={16} class="flex-none text-(--text-2)" />
		<span class="sr-only">Repository</span>
		<span class="min-h-7 min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) font-medium leading-7 text-fg" title={name}>{name}</span>
		{#if locked}<span class="flex flex-none items-center text-(--text-2)" title="Read-only in this workspace: new projects only read it" data-repo-locked><Icon name="lock" size={14} /><span class="sr-only">Read-only in this workspace</span></span>{/if}
		{#if onmenu}
			<button
				type="button"
				aria-label="Repository settings"
				title="Branch, read-only, test baseline"
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				data-repo-menu
				class={cx("grid size-7 flex-none place-items-center rounded-(--r-2) border-none text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg", menuOpen ? "bg-(--press) text-fg" : "bg-transparent")}
				onclick={(event) => onmenu(event.currentTarget)}
			>
				<Icon name="ellipsis" size={16} />
			</button>
		{/if}
	</div>
	<div class="flex flex-none flex-col gap-1 px-3 pb-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
		{#if error}
			<span class="break-words text-danger-text" role="status" data-repo-error>{error}</span>
			{#if errorDetail}<span class="text-(--text-2)" data-repo-error-detail>{errorDetail}</span>{/if}
		{:else if syncing}
			<span class="flex min-h-5 items-center gap-2" role="status" data-repo-syncing><Spinner size={14} />{syncLabel}</span>
		{:else if switching}
			<span class="flex min-h-5 items-center gap-2" role="status" data-repo-switching={switching}><Spinner size={14} /><span class="min-w-0 truncate">Checking out <span class="font-mono">{switching}</span>…</span></span>
		{:else}
			<!-- The branch the board reads, the commit it is at and how fresh that is. -->
			<span class="flex min-h-5 min-w-0 items-center gap-1.5" data-repo-mode={locked ? "readonly" : "worktree"}>
				<Icon name="git-branch" size={14} class="flex-none" />
				<span class="min-w-0 truncate font-mono text-fg" title="The branch this board reads" data-repo-branch={branch}>{branch}</span>
				{#if head}<span aria-hidden="true">·</span><span class="flex-none font-mono" title="The commit the workspace has checked out" data-repo-head={head}>{head}</span>{/if}
				{#if synced}<span class="min-w-0 flex-1 truncate text-right" data-repo-synced>{synced}</span>{/if}
			</span>
			{#if offDefault}
				<span class="flex min-w-0 items-center gap-1.5" data-repo-off-default={defaultBranch}>
					<Icon name="git-merge" size={14} class="flex-none" /><span class="min-w-0 truncate">Main branch here. GitHub's default is <span class="font-mono">{defaultBranch}</span>.</span>
				</span>
			{/if}
			{#if note}<span data-repo-note>{note}</span>{/if}
			{#if highlights > 0}<span class="flex items-center gap-1.5" data-repo-highlights={highlights}><span class="w-3.5 flex-none text-center text-warn-text" aria-hidden="true">★</span>{plural(highlights, "highlight")}</span>{/if}
		{/if}
	</div>
	<!-- The projects working in a worktree of it: each with its pull request and its changes. Nothing while there are none. -->
	{#if projects.length}
		<div class="flex max-h-[40%] min-h-[64px] shrink flex-col border-t border-line px-1.5 py-1.5" data-repo-projects={projects.length}>
			<span class="flex items-center gap-2 px-1.5 pb-0.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">
				<span class="flex-1">{plural(projects.length, "project")}</span>
				<span class="min-w-0 truncate font-normal" title="Every project opens its pull request into {main}, this workspace's main branch" data-repo-merge-into={main}>merge into <span class="font-mono">{main}</span></span>
			</span>
			<ul class="m-0 flex min-h-0 list-none flex-col overflow-y-auto overscroll-contain p-0">
				{#each projects as project (project.id)}
					<li class="flex-none">
						<button
							type="button"
							aria-disabled={!onproject}
							class={cx("flex w-full min-w-0 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-1.5 py-1 text-left text-(length:--text-sm)/(--lh)", onproject && "hover:bg-(--hover)")}
							title="Open {project.title}"
							data-repo-project={project.id}
							onclick={() => onproject?.(project.id)}
						>
							<span class="min-w-0 flex-1 truncate text-fg">{project.title}</span>
							{#if project.pr}<span class={cx("flex-none tabular-nums", project.pr.state === "open" && !project.pr.draft ? "text-info-text" : "text-(--text-2)")} title={prTitle(project.pr)} data-repo-project-pr={project.pr.number}>#{project.pr.number}</span>{/if}
							<span class="flex-none tabular-nums" title="{project.additions} lines added, {project.deletions} removed"><span class="text-ok-text">+{project.additions}</span> <span class="text-danger-text">−{project.deletions}</span></span>
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
	{#if rows}
		<!-- Focusable so the keyboard can scroll it. Keeps room for a few rows, whatever the projects take. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label="Files in {name}" tabindex="0" data-scroll class="mx-2 mb-2 flex min-h-[52px] flex-1 flex-col overflow-y-auto overscroll-contain rounded-(--r-2) border border-line bg-(--panel) px-1.5 py-1 font-mono text-(length:--text-sm)/(--lh)">
			{#each rows as row (row.path)}
				<span class={cx("flex flex-none items-center gap-1.5", row.dir ? "text-(--text-2)" : "text-fg")}>
					{#if row.highlighted}<span class="w-4 flex-none text-center font-sans text-(length:--text-sm)/(--lh) text-warn-text" title="Highlighted">★</span>{:else}<Icon name={row.dir ? "folder" : "file"} size={14} class="w-4 flex-none text-(--text-2)" />{/if}
					<span class="min-w-0 flex-1 truncate">{row.name}{row.dir ? "/" : ""}</span>
				</span>
			{:else}
				<span class="px-1 font-sans text-(length:--text-sm)/(--lh) text-(--text-2)">{rowsNote ?? "No files"}</span>
			{/each}
		</div>
	{/if}
	<!-- Not `disabled` while cloning: a disabled button swallows the press, and the block must still move by it. -->
	<div class="mt-auto grid flex-none grid-cols-2 gap-1.5 border-t border-line p-2" data-repo-actions>
		{#each buttons as button, i (button.id)}
			<button
				type="button"
				aria-disabled={syncing}
				title={button.title}
				data-repo-action={button.id}
				class={cx(
					"inline-flex h-8 min-w-0 items-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-2.5 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150",
					syncing ? "cursor-grab opacity-50" : "hover:bg-(--hover)",
					buttons.length % 2 === 1 && i === buttons.length - 1 && "col-span-2",
				)}
				onclick={() => {
					if (!syncing) button.run();
				}}
			>
				<Icon name={button.icon} size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate text-left">{button.label}</span>
				{#if button.count !== null}<span class="flex-none font-normal tabular-nums text-(--text-2)" data-repo-count={button.count}>{button.count}</span>{/if}
			</button>
		{/each}
	</div>
</div>
