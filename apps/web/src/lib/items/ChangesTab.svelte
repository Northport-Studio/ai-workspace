<script lang="ts">
	/*
	 * The Changes tab (step W14): what the item's agent changed, per repository. Uncommitted, the last commit or the
	 * whole branch (or one commit, picked), its files with +/−, each opening its diff (`DiffView`, unified or split,
	 * kept). J/K walk the files, V ticks one viewed and folds it. The tab's system (`ItemChanges`) reads git while the
	 * tab shows. W15: a `+` in the gutter comments on a line (its thread under the line, "Send to agent" posts it to the
	 * item's chat), and the item's conflicts are settled here, hunk by hunk: a file two writers changed
	 * (`ConflictView`) or a merge of the base half done (`ConflictEditor`).
	 */
	import { plural } from "@yard/shared";
	import { Alert, Button, CommitPicker, DiffThread, DiffView, EmptyState, Icon, IconButton, Menu, Segmented, Skeleton, Spinner, type DiffMode } from "@yard/shared/ui";
	import ConflictEditor from "#lib/code/ConflictEditor.svelte";
	import type { WorktreeGit } from "#lib/code/git.svelte.ts";
	import ConflictView from "#lib/conflicts/ConflictView.svelte";
	import type { CommentThread } from "#lib/comments/comments.svelte.ts";
	import { untrack } from "svelte";
	import { NEW_THREAD, SCOPES, type ChangesScope, type ItemChanges } from "./changes.svelte.ts";

	interface Props {
		changes: ItemChanges;
		/** Viewers read the diff and its comments; they do not write. */
		canEdit?: boolean;
		phone?: boolean;
		/** `?conflict=<id>` (Items › Conflicts): open that conflict once it is in the list. */
		focusConflict?: string | null;
		/** Make item: a new item from this repository's branch, or its pull request once there is one (`gitItemRequest`). */
		onmakeitem?: (git: WorktreeGit) => void;
	}

	let { changes, canEdit = true, phone = false, focusConflict = null, onmakeitem }: Props = $props();

	let focused: string | null = null;
	$effect(() => {
		if (!focusConflict || focused === focusConflict || !changes.conflicts.some((c) => c.id === focusConflict)) return;
		focused = focusConflict;
		untrack(() => changes.openConflict(focusConflict));
	});
	const review = $derived(changes.review);

	let pickerAnchor = $state<HTMLElement | null>(null); // ui-state: the commit picker's button while it is open

	$effect(() => changes.follow());

	const git = $derived(changes.git);
	const scopeItems = $derived(SCOPES.map((s) => ({ value: s.value, label: s.label })));
	const scopeValue = $derived(changes.scope.startsWith("sha:") ? "" : changes.scope);
	const pickedCommit = $derived(changes.scope.startsWith("sha:") ? (git?.commits.find((c) => c.sha === changes.scope.slice(4)) ?? null) : null);

	const ST: Record<string, { cls: string; label: string }> = { A: { cls: "a", label: "Added" }, M: { cls: "m", label: "Modified" }, D: { cls: "d", label: "Deleted" }, R: { cls: "m", label: "Renamed" }, U: { cls: "u", label: "Conflicted" } };

	const nameOf = (path: string) => path.split("/").pop() ?? path;
	$effect(() => {
		if (git && changes.byHand) git.manual.sync(git.conflicted);
	});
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
		<EmptyState size="page" class="flex-1" title="No worktree" icon="git-compare">This item has no repository checked out in a worktree of its own, so there is no diff to show.</EmptyState>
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
			{#if review && canEdit && changes.toSend.length}
				<Button size="sm" variant="secondary" icon="message-square" loading={review.sending?.startsWith("all:") ?? false} onclick={() => void changes.sendAll()} data-changes-send-all>Send {plural(changes.toSend.length, "comment")} to {review.agent}</Button>
			{/if}
			{#if onmakeitem && git}
				<Button size="sm" variant="ghost" icon="plus" disabled={!git.status} title={git.pr ? `Make an item from PR #${git.pr.number}` : "Make an item from this branch"} onclick={() => onmakeitem(git)} data-changes-make-item>Make item</Button>
			{/if}
			{#if !phone}<Segmented items={[{ value: "unified", label: "Unified" }, { value: "split", label: "Split" }]} value={changes.mode} onchange={(v) => changes.setMode(v as DiffMode)} size="sm" label="Diff layout" />{/if}
		</div>

		{#if changes.conflicts.length && !changes.conflict}
			<div class="conflicts" data-changes-conflicts>
				<Alert tone="warning" title={`${plural(changes.conflicts.length, "file")} in conflict`}>
					Two writers changed {changes.conflicts.length === 1 ? "this file" : "these files"} at once. Pick what to keep, hunk by hunk.
				</Alert>
				<ul class="conflict-list">
					{#each changes.conflicts as conflict (conflict.id)}
						<li class="p-change">
							<span class="p-change-st u" title="Conflicted">U</span>
							<span class="p-change-name">{conflict.title ?? nameOf(conflict.path)}</span>
							<span class="p-change-dir">{dirOf(conflict.path)}</span>
							<Button size="sm" variant="secondary" onclick={() => changes.openConflict(conflict.id)} data-changes-conflict={conflict.id}>Resolve</Button>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if changes.conflict}
			<div class="conflict" data-changes-conflict-view>
				<div class="conflict-head">
					<Button size="sm" variant="ghost" icon="arrow-left" onclick={() => changes.closeConflict()}>Back to the changes</Button>
				</div>
				<ConflictView review={changes.conflict} {canEdit} {phone} />
			</div>
		{:else if git && changes.byHand && canEdit}
			<ConflictEditor merge={git.manual} branch={changes.current?.slug ?? ""} base={git.baseLabel} aborting={git.busy === "abort"} onabort={() => void git.abort()} {phone} />
		{:else if !git}
			<EmptyState size="page" class="flex-1" title="Not checked out" icon="git-branch">This repository is not checked out on the item's box yet.</EmptyState>
		{:else if git.error}
			<Alert tone="danger" title="Could not read the worktree">{git.error}</Alert>
		{:else if !git.loaded}
			<div class="skeleton" aria-busy="true">{#each { length: 6 } as _, i (i)}<Skeleton height={24} />{/each}</div>
		{:else if !changes.files.length}
			<EmptyState size="page" class="flex-1" title="No changes here" icon="circle-check">{changes.scope === "uncommitted" ? "Everything is committed." : "Nothing changed in what is picked."}</EmptyState>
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
									{@const placed = changes.commentsOf(file.path, diff.hunks)}
									<DiffView
										hunks={diff.hunks}
										path={file.path}
										mode={phone ? "unified" : changes.mode}
										headless
										stat={{ add: file.additions, del: file.deletions }}
										comments={placed.comments}
										onComment={review && canEdit ? (line, side) => changes.compose(file.path, diff.hunks, line, side) : undefined}
									>
										{#snippet thread(id)}
											{#if id === NEW_THREAD}{@render newThread()}{:else}{@const t = changes.threadById(id)}{#if t}{@render lineThread(t, false)}{/if}{/if}
										{/snippet}
									</DiffView>
									{#if placed.outdated.length}
										<div class="outdated" data-changes-outdated>
											<span class="p-c3">{plural(placed.outdated.length, "comment")} on lines no longer in this diff</span>
											{#each placed.outdated as t (t.id)}{@render lineThread(t, true)}{/each}
										</div>
									{/if}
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

{#snippet lineThread(thread: CommentThread, outdated: boolean)}
	{#if review}
		{@const anchor = thread.anchor.kind === "diff" ? thread.anchor : null}
		<DiffThread
			title={review.titleOf(thread as never)}
			comments={review.items(thread)}
			resolved={thread.resolved}
			{outdated}
			quote={anchor?.quote}
			canWrite={canEdit}
			agent={review.agent}
			onsend={canEdit ? () => void review.send(thread as never) : undefined}
			sending={review.sending === thread.id}
			sent={review.sentLabel(thread)}
			resolvedLabel={review.resolvedLabel(thread)}
			onresolve={(resolved) => void review.resolve(thread.id, resolved)}
			replying={review.replying === thread.id}
			onreplying={(open) => (review.replying = open ? thread.id : null)}
			draft={review.comments.drafts[thread.id] ?? ""}
			busy={review.comments.busy?.endsWith(thread.id) ?? false}
			ondraft={(text) => (review.comments.drafts = { ...review.comments.drafts, [thread.id]: text })}
			onreply={() => void review.answer(thread.id)}
			ondelete={(id) => void review.remove(id)}
			mentions={review.mentions}
		/>
	{/if}
{/snippet}

{#snippet newThread()}
	{#if review && review.composing}
		{@const anchor = review.composing}
		{@const key = review.composeKey}
		<DiffThread
			title={`Comment on ${anchor.side === "old" ? "removed " : ""}line ${anchor.line}`}
			comments={[]}
			canWrite
			replying
			onreplying={() => (review.composing = null)}
			draft={review.comments.drafts[key] ?? ""}
			busy={review.comments.busy === `start:${key}`}
			ondraft={(text) => (review.comments.drafts = { ...review.comments.drafts, [key]: text })}
			onreply={() => void review.submit()}
			mentions={review.mentions}
		/>
	{/if}
{/snippet}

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
	.conflicts {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.conflict-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.conflict {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.conflict-head {
		padding: var(--s1) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.outdated {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2);
		border-top: 1px solid var(--line);
	}
	@media (max-width: 760px) {
		.bar {
			padding: var(--s2);
		}
		.bar :global(.p-btn),
		.toggle,
		.p-change :global(.p-ib) {
			min-height: 44px;
		}
		.p-change :global(.p-ib) {
			min-width: 44px;
		}
		.diff {
			margin: 0 0 var(--s2);
			border-radius: 0;
		}
	}
</style>
