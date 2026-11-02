<script lang="ts">
	/*
	 * One thing opened in a pane, as its kind says. A file, a report, a project and a commit are drawn here; a doc, a sheet,
	 * a prototype, a goal and a monitor are their pages in a frame with no chrome, since those hold the workspace's state.
	 */
	import { Button, DiffLines, Spinner, Status } from "@yard/shared/ui";
	import { fileHref } from "#lib/chat/file-links.svelte.ts";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import DiffFile from "#lib/code/DiffFile.svelte";
	import "#lib/code/highlight.css";
	import type { CodeRoot } from "#lib/code/roots.ts";
	import ReportCard from "#lib/container/ReportCard.svelte";
	import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { projectViewHref } from "./view-tabs.ts";
	import { PANE_FRAME, type PaneEntry } from "./pane.svelte.ts";
	import { projectStatus } from "./project-groups.ts";

	interface Props {
		entry: PaneEntry;
		session: WorkspaceSession;
		base: string;
		ondirty: (dirty: boolean) => void;
	}

	let { entry, session, base, ondirty }: Props = $props();
	const ref = $derived(entry.ref);
	const slug = $derived(ref.scope?.containerId ?? (ref.kind === "project" ? ref.id : null));
	const project = $derived(slug ? (session.containerState?.bySlug(slug) ?? null) : null);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const LINK = "text-small text-accent-text underline underline-offset-2 hover:text-fg";

	const root = $derived<CodeRoot>(slug ? (ref.repo?.repoId ? { scope: "worktree", container: slug, repo: ref.repo.repoId } : { scope: "container", container: slug }) : { scope: "workspace" });
	const target = $derived(entry.view === "file" ? { path: ref.id, ...(ref.repo?.lines ? { line: ref.repo.lines.from } : {}) } : null);

	let diff = $state.raw<CommitDiff | null>(null);
	$effect(() => {
		if (entry.view !== "commit") return;
		const made = new CommitDiff(workspaceId, slug, ref.id, ref.repo?.repoId ?? null);
		diff = made;
		void made.load();
	});
</script>

{#if entry.view === "file"}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-pane-file={ref.id}>
		<FileWorkbench {workspaceId} {root} initialPath={ref.id} {target} readOnly={!session.canEdit} toast={(text, tone) => session.toast(text, tone)} compact ondirtychange={ondirty} />
	</div>
{:else if entry.view === "report"}
	<div class="min-h-0 flex-1 overflow-y-auto p-4" data-scroll>
		{#if project}<ReportCard {session} container={project} {base} />{:else}<p class="m-0 text-body text-fg-muted">This project's report is on its page: Expand opens it.</p>{/if}
	</div>
{:else if entry.view === "project"}
	<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5 max-sm:p-4" data-scroll data-pane-project={ref.id}>
		{#if project}
			{@const status = projectStatus(project)}
			<h2 class="m-0 text-h3 font-bold text-fg [overflow-wrap:anywhere]">{project.title}</h2>
			<span class="flex text-small"><Status variant="plain" label={status.label} tone={status.tone} /></span>
			{#each project.repos.filter((repo) => !repo.worktreeRemoved) as repo (repo.linkId)}
				<p class="m-0 truncate font-mono text-small text-fg-muted">{repo.fullName} · {repo.branch}</p>
			{/each}
			<div class="flex flex-wrap items-center gap-3">
				<a class={LINK} href={fileHref(base, project.slug, { root: "", path: "spec.md" })} data-pane-project-spec>spec.md</a>
				{#if project.reportAt}<a class={LINK} href={`${projectViewHref(base, project.slug, "changes")}#report`} data-pane-project-report>Report</a>{/if}
			</div>
		{:else}
			<p class="m-0 text-body text-fg-muted">This project is closed, or not in this workspace's list.</p>
			<span class="self-start"><Button variant="secondary" size="sm" href={entry.href} external>Open it</Button></span>
		{/if}
	</div>
{:else if entry.view === "commit"}
	<div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4" data-scroll data-pane-commit={ref.id}>
		{#if !diff || diff.loading}
			<span class="flex items-center gap-2 text-small text-fg-muted"><Spinner />Loading changes…</span>
		{:else if diff.error}
			<p class="m-0 text-small text-danger-text" role="alert">{diff.error}</p>
		{:else}
			{#each diff.files as file (file.path)}
				{@const body = diff.diffs.get(file.path)}
				<DiffFile path={file.path} status={file.status === "U" ? "A" : file.status} additions={file.additions} deletions={file.deletions} open={diff.open.has(file.path)} loading={body?.loading ?? false} ontoggle={() => diff?.toggle(file.path)}>
					{#if body && !body.loading}<DiffLines lines={body.lines} numbers wrap />{/if}
				</DiffFile>
			{:else}
				<span class="text-small text-fg-muted">This commit changed no files.</span>
			{/each}
		{/if}
	</div>
{:else}
	<iframe name={PANE_FRAME} title={entry.title} src={entry.href} class="min-h-0 w-full flex-1 border-none bg-bg" data-pane-frame></iframe>
{/if}
