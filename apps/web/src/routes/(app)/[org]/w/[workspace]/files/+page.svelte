<script lang="ts">
	/*
	 * Files of the workspace: only its own folder (boards, uploads, what the workspace agent writes). Repository files
	 * are in each project's Files tab, on its branch. An old link to a project's files goes there.
	 */
	import { untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { ConfirmDialog, Icon, ViewTabs } from "@yard/shared/ui";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import { fileTarget, type CodeRoot } from "#lib/code/roots.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import ViewRow from "#lib/workspace/ViewRow.svelte";
	import { workspaceTabs } from "#lib/workspace/views.svelte.ts";

	const shell = useShell();
	const workspaceId = $derived(shell.workspace.id);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const session = useSession();
	// Board goes back to the board that was open.
	const tabsList = $derived(workspaceTabs(base, session.sheetId));

	$effect(() => untrack(() => shell.setView("files")));
	const root: CodeRoot = { scope: "workspace" };

	// `?root=container:<slug>` or `worktree:<slug>:<repo>` from before: those files live in the project now.
	$effect(() => {
		const old = page.url.searchParams.get("root");
		const project = old?.match(/^(?:container|worktree):([^:]+)(?::(.+))?$/);
		if (project) untrack(() => void goto(`${base}/c/${project[1]}?tab=files${project[2] ? `&root=${encodeURIComponent(project[2])}` : ""}`, { replaceState: true }));
	});

	const readOnlyReason = $derived(shell.workspace.role === "viewer" ? "You have view access to this workspace." : !shell.runnerOnline ? "The runner is offline. Files can be edited again when it is back." : undefined);

	// A file the address asks for (`?path=…&line=…`, what a file name in the chat links to). Following the
	// same link again is a navigation too: it opens the file again after another was picked in the tree.
	let navigations = $state(0);
	afterNavigate(() => void (navigations += 1));
	const wantedFile = $derived.by(() => {
		void navigations;
		return fileTarget(page.url.searchParams);
	});

	let dirty = $state(false);
	/** Something that would drop unsaved edits, waiting for the person to confirm. */
	let pending = $state.raw<{ href: string } | null>(null);
	let confirmed = false;

	beforeNavigate((navigation) => {
		if (!dirty || confirmed) return;
		if (navigation.willUnload) return navigation.cancel();
		if (!navigation.to) return;
		navigation.cancel();
		pending = { href: navigation.to.url.pathname + navigation.to.url.search };
	});

	function leave() {
		const next = pending;
		pending = null;
		if (!next) return;
		confirmed = true;
		void goto(next.href).finally(() => (confirmed = false));
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="files">
	<!-- The same row, in the same place, as the board's toolbar row: the view tabs, then what this view is. -->
	<ViewRow>
		{#snippet tabs()}<ViewTabs tabs={tabsList} value="files" label="Workspace views" compact={viewport.phone} />{/snippet}
		<h1 class="m-0 flex-none text-body font-semibold" data-view-bar>Workspace files</h1>
		<p class="m-0 flex min-w-0 items-center gap-1.5 truncate text-small text-fg-muted max-sm:hidden"><Icon name="info" size={16} class="flex-none" /><span class="truncate">Repository files are in each project's Files tab, on its branch.</span></p>
	</ViewRow>
	<FileWorkbench {workspaceId} {root} target={wantedFile} readOnly={!shell.canEdit} {readOnlyReason} toast={(text, tone) => shell.toast(text, tone)} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
</div>

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
