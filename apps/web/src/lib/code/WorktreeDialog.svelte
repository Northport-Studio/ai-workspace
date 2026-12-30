<!--
	Rename a project worktree's branch, or remove the worktree (its checkout goes, its branch stays). Asked from the
	worktree's menu in Code and Files. Stateless: the page passes `WorktreeActions`' fields and its calls.
-->
<script lang="ts">
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Modal, TextField } from "@yard/shared/ui";
	import type { WorktreeRef } from "./code-app.svelte.ts";
	import type { WorktreeAction } from "./worktree-actions.svelte.ts";

	interface Props {
		action: WorktreeAction;
		worktree: WorktreeRef;
		/** Rename: the name being typed, and why it cannot be sent. */
		branch: string;
		problem: string | null;
		busy: boolean;
		error: string | null;
		onbranch: (value: string) => void;
		onsubmit: () => void;
		onclose: () => void;
	}

	let { action, worktree, branch, problem, busy, error, onbranch, onsubmit, onclose }: Props = $props();

	const title = $derived(action === "rename" ? `Rename ${worktree.branch}` : `Remove the worktree of ${worktree.repo}?`);
</script>

<Modal width={460} label={title} {onclose}>
	<DialogHeader
		{title}
		description={action === "rename" ? `The branch of ${worktree.title}'s worktree of ${worktree.repo}.` : `${worktree.title}'s checkout of ${worktree.repo} goes; its branch ${worktree.branch} stays, and working on the project checks it out again.`}
	/>
	<DialogBody>
		{#if action === "rename"}
			{#if worktree.pushed}
				<Alert tone="info" title="Already pushed">A branch that was pushed keeps its name.</Alert>
			{:else}
				<TextField label="Branch" value={branch} mono autofocus error={branch.trim() && branch.trim() !== worktree.branch ? problem : null} oninput={onbranch} onenter={onsubmit} data={{ "data-worktree-branch": "" }} />
			{/if}
		{:else if worktree.dirty > 0}
			<Alert tone="warning" title="{worktree.dirty} uncommitted {worktree.dirty === 1 ? 'file' : 'files'}">Removing the worktree loses them. Commit them first to keep them.</Alert>
		{/if}
		{#if error}<Alert tone="danger" title="It did not work">{error}</Alert>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" onclick={onclose}>Cancel</Button>
		{#if action === "rename"}
			<Button variant="primary" icon="pencil" disabled={worktree.pushed || !!problem || busy} loading={busy} onclick={onsubmit} data-worktree-submit>Rename</Button>
		{:else}
			<Button variant="danger" icon="trash-2" disabled={busy} loading={busy} onclick={onsubmit} data-worktree-submit>{worktree.dirty > 0 ? "Remove and lose them" : "Remove worktree"}</Button>
		{/if}
	</DialogFooter>
</Modal>
