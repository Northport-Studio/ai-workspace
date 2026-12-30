<script lang="ts">
	/*
	 * The Changes tab (step W14): what the item's agent changed, per repository. Uncommitted, the last commit or the
	 * whole branch (or one commit, picked), its files with +/−, each opening its diff (`DiffView`, unified or split,
	 * kept). J/K walk the files, V ticks one viewed and folds it. The tab's system (`ItemChanges`) reads git while the
	 * tab shows.
	 */
	import { Alert, Button, CommitPicker, DiffView, EmptyState, Icon, IconButton, Menu, Segmented, Skeleton, Spinner, type DiffMode } from "@yard/shared/ui";
	import { SCOPES, type ChangesScope, type ItemChanges } from "./changes.svelte.ts";

	interface Props {
		changes: ItemChanges;
	}

	let { changes }: Props = $props();

	let pickerAnchor = $state<HTMLElement | null>(null); // ui-state: the commit picker's button while it is open

	$effect(() => changes.follow());

	const git = $derived(changes.git);
	const scopeItems = $derived(SCOPES.map((s) => ({ value: s.value, label: s.label })));
	const scopeValue = $derived(changes.scope.startsWith("sha:") ? "" : changes.scope);
	const pickedCommit = $derived(changes.scope.startsWith("sha:") ? (git?.commits.find((c) => c.sha === changes.scope.slice(4)) ?? null) : null);

	const ST: Record<string, { cls: string; label: string }> = { A: { cls: "a", label: "Added" }, M: { cls: "m", label: "Modified" }, D: { cls: "d", label: "Deleted" }, R: { cls: "m", label: "Renamed" }, U: { cls: "u", label: "Conflicted" } };
	const nameOf = (path: string) => path.split("/").pop() ?? path;
	const dirOf = (path: string) => path.split("/").slice(0, -1).join("/");

	function keydown(event: KeyboardEvent) {
		if ((event.target as HTMLElement | null)?.closest("input, textarea")) return;
		if (changes.keydown(event)) {
			event.preventDefault();
			if (changes.cursor) document.querySelector(`[data-change-file="${CSS.escape(changes.cursor)}"]`)?.scrollIntoView({ block: "nearest" });
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="changes" tabindex="0" onkeydown={keydown} data-item-changes>
	{#if !changes.repos.length}
		<EmptyState title="No worktree" icon="git-compare">This item has no repository checked out in a worktree of its own, so there is no diff to show.</EmptyState>
	{:else}
		<div class="bar">
			{#if changes.repos.length > 1}
				<Segmented items={changes.repos.map((r) => ({ value: r.linkId, label: r.slug }))} value={changes.current?.linkId ?? ""} onchange={(v) => changes.pick(v)} size="sm" label="Repository" data-changes-repo />
			{:else}
				<span class="repo p-mono"><Icon name="git-branch" class="p-i" />{changes.current?.slug}</span>
			{/if}
			<Segmented items={scopeItems} value={scopeValue} onchange={(v) => changes.setScope(v as ChangesScope)} size="sm" label="What to show" data-changes-scope />
			<Button size="sm" variant="ghost" icon="list" haspopup="listbox" expanded={!!pickerAnchor} onclick={(e) => (pickerAnchor = pickerAnchor ? null : (e.currentTarget as HTMLElement))} data-changes-commit>
				{pickedCommit ? pickedCommit.short : "Pick a commit"}
			</Button>
			<span class="grow"></span>
			{#if changes.files.length}
				<span class="p-diffstat" data-changes-stat><span class="add">+{changes.stat.add}</span><span class="del">−{changes.stat.del}</span></span>
				<span class="p-c3 p-num">{changes.viewedCount}/{changes.files.length} viewed</span>
			{/if}
			<Segmented items={[{ value: "unified", label: "Unified" }, { value: "split", label: "Split" }]} value={changes.mode} onchange={(v) => changes.setMode(v as DiffMode)} size="sm" label="Diff layout" />
		</div>

		{#if !git}
			<EmptyState title="Not checked out" icon="git-branch">This repository is not checked out on the item's box yet.</EmptyState>
		{:else if git.error}
			<Alert tone="danger" title="Could not read the worktree">{git.error}</Alert>
		{:else if !git.loaded}
			<div class="skeleton" aria-busy="true">{#each { length: 6 } as _, i (i)}<Skeleton height={24} />{/each}</div>
		{:else if !changes.files.length}
			<EmptyState title="No changes here" icon="circle-check">{changes.scope === "uncommitted" ? "Everything is committed." : "Nothing changed in what is picked."}</EmptyState>
		{:else}
			<div class="files p-changes" role="list" aria-label="Changed files">
				{#each changes.files as file (file.path)}
					{@const st = ST[file.status] ?? ST.M!}
					{@const open = changes.isOpen(file.path)}
					{@const viewed = changes.isViewed(file.path)}
					{@const diff = open ? changes.hunksOf(file.path) : null}
					<div class="file" role="listitem" class:viewed>
						<div class={["p-change", changes.cursor === file.path && "is-selected"]} data-change-file={file.path}>
							<button class="toggle" type="button" aria-expanded={open} onclick={() => changes.toggle(file.path)}>
								<Icon name={open ? "chevron-down" : "chevron-right"} class="p-i" />
								<span class={["p-change-st", st.cls]} title={st.label}>{file.status}</span>
								<span class="p-change-name">{nameOf(file.path)}</span>
								<span class="p-change-dir">{dirOf(file.path)}</span>
							</button>
							{#if file.binary}<span class="p-c3">binary</span>{:else}<span class="p-diffstat"><span class="add">+{file.additions}</span><span class="del">−{file.deletions}</span></span>{/if}
							<IconButton label={viewed ? "Viewed (V)" : "Mark viewed (V)"} toggle active={viewed} size={22} onclick={() => changes.toggleViewed(file.path)} data-change-viewed={file.path}>
								<Icon name={viewed ? "eye-off" : "eye"} class="p-i" />
							</IconButton>
						</div>
						{#if open}
							<div class="diff">
								{#if !diff || diff.loading}
									<div class="loading"><Spinner size="sm" /> Reading the diff…</div>
								{:else if diff.error}
									<Alert tone="danger" title="Could not read the diff">{diff.error}</Alert>
								{:else if file.binary || !diff.hunks.length}
									<p class="p-c3 note">{file.binary ? "A binary file: no text diff." : "No text changes (a rename or mode change)."}</p>
								{:else}
									<DiffView hunks={diff.hunks} path={file.path} mode={changes.mode} headless stat={{ add: file.additions, del: file.deletions }} />
									{#if diff.truncated}<p class="p-c3 note">The diff is long: only its start is shown.</p>{/if}
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>

{#if pickerAnchor && git}
	<Menu anchor={pickerAnchor} label="Pick a commit" wide onclose={() => (pickerAnchor = null)}>
		<CommitPicker
			commits={git.commitItems}
			selected={git.selected}
			dirtyCount={git.dirty}
			onselect={(value) => {
				git.select(value);
				pickerAnchor = null;
			}}
		/>
	</Menu>
{/if}

<style>
	.changes {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		overflow: auto;
		outline: none;
	}
	.bar {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
		background: var(--bg);
	}
	.repo {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		font-size: var(--text-sm);
	}
	.grow {
		flex: 1;
	}
	.skeleton {
		display: flex;
		flex-direction: column;
		gap: var(--s-1);
		padding: var(--s3);
	}
	.files {
		padding: var(--s1) 0 var(--s6);
	}
	.p-change {
		padding-left: var(--s2);
	}
	.toggle {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 6px;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.file.viewed .p-change-name {
		color: var(--text-3);
	}
	.diff {
		margin: 0 var(--s3) var(--s2);
		overflow: hidden;
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.loading {
		display: flex;
		align-items: center;
		gap: var(--s1);
		padding: var(--s2);
		color: var(--text-3);
	}
	.note {
		margin: 0;
		padding: var(--s2);
	}
</style>
