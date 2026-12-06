<script lang="ts">
	/* More → History: what was saved in the workspace, each entry's changes large and a revert to it. */
	import { untrack } from "svelte";
	import { ConfirmDialog, HistoryList, PageHeader, type HistoryCommit } from "@yard/shared/ui";
	import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import CommitDiffOverlay from "#lib/workspace/CommitDiffOverlay.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	const history = $derived(session.history);
	$effect(() => untrack(() => session.setView("history")));
	$effect(() => {
		if (session.runnerOnline) void history?.load();
	});

	const commits = $derived<(HistoryCommit & { author: string })[]>((history?.commits ?? []).map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, author: commit.author, isHead: commit.isHead, when: relativeTime(commit.date) })));
	const headLabel = $derived(`${history?.shortHead ?? session.head?.slice(0, 7) ?? "No history"} on main`);
	let reverting = $state<HistoryCommit | null>(null);
	let viewing = $state.raw<{ commit: HistoryCommit & { author?: string }; diff: CommitDiff } | null>(null);

	function openCommit(sha: string) {
		const commit = commits.find((candidate) => candidate.sha === sha);
		if (!commit || !session.workspace) return;
		const diff = new CommitDiff(session.workspace.id, null, sha);
		viewing = { commit, diff };
		void diff.load();
	}
	function askRevert(sha: string) {
		if (!session.canEdit) return session.toast(session.runnerOnline ? "Viewers cannot revert the canvas." : "The computer is offline, so the canvas cannot be reverted.");
		reverting = commits.find((commit) => commit.sha === sha) ?? null;
		viewing = null;
	}
	async function revert() {
		if (!history || !reverting) return;
		const target = reverting;
		try {
			await history.revert(target.sha);
			session.toast(`Reverted to ${target.short}`);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			reverting = null;
		}
	}
</script>

<svelte:head><title>History · {session.workspace?.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="history">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[820px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<PageHeader bold title="History" description={headLabel} />
			<HistoryList {commits} canRevert={session.workspace?.role !== "viewer"} loading={history?.loading ?? false} empty={session.runnerOnline ? "No history yet." : "History is not available while the computer is offline."} onrevert={askRevert} onopen={session.runnerOnline ? openCommit : undefined} />
		</div>
	</div>
</div>

{#if viewing}
	{@const shown = viewing}
	<CommitDiffOverlay commit={shown.commit} diff={shown.diff} onrevert={!shown.commit.isHead && session.workspace?.role !== "viewer" ? () => askRevert(shown.commit.sha) : undefined} onclose={() => (viewing = null)} />
{/if}

{#if reverting}
	<ConfirmDialog title={`Revert to ${reverting.short}?`} body={`The canvas goes back to how it was at "${reverting.message}". This is saved as a new entry, so nothing in the history is lost.`} confirmLabel="Revert canvas" busy={history?.reverting !== null} onconfirm={revert} oncancel={() => (reverting = null)} />
{/if}
