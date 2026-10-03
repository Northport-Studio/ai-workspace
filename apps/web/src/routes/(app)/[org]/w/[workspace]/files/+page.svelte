<script lang="ts">
	/* Files of the workspace: its home, the reference clones of its repositories, and each container with its worktrees. */
	import { untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { ConfirmDialog, Select, type SelectOption } from "@yard/shared/ui";
	import CodeToolbar from "#lib/code/CodeToolbar.svelte";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";

	const shell = useShell();
	const workspaceId = $derived(shell.workspace.id);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);

	const sources = $derived(sourcesOf(workspaceId));
	$effect(() => sources.use());
	$effect(() => untrack(() => shell.setView("files")));

	interface RootChoice extends SelectOption {
		root: CodeRoot;
	}

	const choices = $derived<RootChoice[]>([
		{ value: "workspace", label: "Workspace", hint: "~", root: { scope: "workspace" } },
		...sources.repos.filter((mounted) => mounted.status === "ready").map((mounted) => ({ value: `repo:${mounted.repo.slug}`, label: mounted.repo.fullName, hint: "read-only", root: { scope: "repo", repo: mounted.repo.slug } as CodeRoot })),
		...sources.containers.flatMap((container) => [
			{ value: `container:${container.slug}`, label: container.title, hint: "project", root: { scope: "container", container: container.slug } as CodeRoot },
			...container.repos
				.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved)
				.map((repo) => ({ value: `worktree:${container.slug}:${repo.slug}`, label: `${container.title} › ${repo.slug}`, hint: repo.branch, root: { scope: "worktree", container: container.slug, repo: repo.slug } as CodeRoot })),
		]),
	]);

	// The root is in the address, so a reload or a shared link opens the same files.
	const wanted = $derived(page.url.searchParams.get("root") ?? "workspace");
	// Until the lists have loaded an unknown root is not yet wrong; after that it falls back to the workspace.
	const choice = $derived(choices.find((option) => option.value === wanted) ?? (sources.loaded ? choices[0]! : null));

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

	const hrefFor = (value: string) => (value === "workspace" ? `${base}/files` : `${base}/files?root=${encodeURIComponent(value)}`);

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
	<CodeToolbar canvasHref={base} view="files" onview={(view) => view === "git" && goto(`${base}/git`)}>
		<Select size="sm" value={choice?.value ?? ""} options={choices} placeholder="Which files" class="w-[260px] max-w-full" onchange={(value) => goto(hrefFor(value), { reset: false })} />
	</CodeToolbar>

	{#if choice}
		{#key rootKey(choice.root)}
			<FileWorkbench {workspaceId} root={choice.root} target={wantedFile} readOnly={!shell.canEdit} {readOnlyReason} toast={(text, tone) => shell.toast(text, tone)} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
		{/key}
	{:else}
		<div class="paper min-h-0 flex-1 bg-paper"></div>
	{/if}
</div>

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
