<script lang="ts">
	/*
	 * A merge's conflicts resolved by hand (Changes tab), in conflict mode (A23): the files in conflict on the left,
	 * the open file's clashes three ways (this branch / where both started, when git wrote it / the base merged in),
	 * each taken from a side, both, or written by hand; on a phone one clash at a time as cards. What it does lives
	 * in `ManualMerge`; `ThreeWay` lays the clashes out, the same view a saved file's conflict uses.
	 */
	import { Banner, Button, Spinner } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import ThreeWay from "#lib/conflicts/ThreeWay.svelte";
	import { fromParts, pickOfChoice, type ThreeWayFile } from "#lib/conflicts/three-way.ts";
	import type { ManualMerge } from "./manual-merge.svelte.ts";

	interface Props {
		merge: ManualMerge;
		/** This worktree's branch, and the base merged into it. */
		branch: string;
		base: string;
		/** Aborting is under way. */
		aborting?: boolean;
		onabort: () => void;
		/** One clash at a time, as cards; the files picked from a list box. */
		phone?: boolean;
	}

	let { merge, branch, base, aborting = false, onabort, phone = false }: Props = $props();

	const path = $derived(merge.selected);
	const file = $derived(merge.file(path));
	const hunks = $derived(fromParts(merge.parts(path)));
	const busy = $derived(merge.finishing || aborting || !!file?.saving);

	function state(item: string): { tone: "ok" | "danger" | "info"; label: string } {
		const left = merge.left(item);
		const entry = merge.file(item);
		if (entry?.binary) return { tone: "info", label: "Kept as is" };
		if (entry?.missing) return { tone: "info", label: "Deleted on one side" };
		if (left > 0) return { tone: "danger", label: plural(left, "conflict") };
		return merge.dirty(item) ? { tone: "info", label: "Not saved" } : { tone: "ok", label: "Resolved" };
	}

	const files = $derived<ThreeWayFile[]>(
		[...merge.files.keys()].map((item) => {
			const status = state(item);
			return { id: item, name: item.split("/").pop() ?? item, sub: item, tone: status.tone, state: status.label };
		}),
	);
	const textOf = (index: number): string => {
		const choice = file?.picks[index];
		return typeof choice === "object" ? choice.text : "";
	};
	const footnote = $derived(path ? (merge.left(path) ? `${plural(merge.left(path), "conflict")} left in this file` : merge.dirty(path) ? "Resolved, not saved yet" : "Saved") : "");
</script>

<section class="merge" data-manual-merge aria-label="Resolve conflicts">
	<header class="top">
		<div class="intro">
			<h2>Resolve conflicts with {base}</h2>
			<p class="p-c2">Take a side for each conflict, or edit the result. Nothing is committed until you commit the merge.</p>
		</div>
		<span class="p-conflict-count" data-manual-merge-left>{merge.ready ? "Every conflict is resolved" : `${plural(merge.unresolved, "file")} to resolve`}</span>
		<Button size="sm" variant="secondary" loading={aborting} disabled={merge.finishing} onclick={() => onabort()}>Abort merge</Button>
		<Button size="sm" variant="primary" loading={merge.finishing} disabled={!merge.ready || aborting} onclick={() => void merge.finish()}>Commit merge</Button>
	</header>

	<div data-manual-merge-open={path ?? ""}>
		<ThreeWay
			{files}
			selected={path}
			onselect={(id) => (merge.selected = id)}
			path={path ?? ""}
			oursLabel={branch}
			theirsLabel={base}
			{hunks}
			pickOf={(index) => pickOfChoice(file?.picks[index])}
			{textOf}
			editing={file?.editing ?? null}
			disabled={busy}
			{phone}
			ontake={(index, side) => path && merge.choose(path, index, side)}
			onedit={(index) => path && merge.editConflict(path, index)}
			ontext={(index, text) => path && merge.setConflictText(path, index, text)}
			onresolve={file && !file.loading && !file.error && !file.binary && !file.missing ? () => path && void merge.save(path) : undefined}
			resolveLabel="Save file"
			canResolve={!!path && merge.dirty(path)}
			resolving={!!file?.saving}
			{footnote}
			body={!path || !file || file.loading || file.error || file.missing || file.binary || file.whole !== null ? other : undefined}
		>
			{#snippet toolbar()}
				{#if path && file && !file.loading && !file.error && !file.binary && !file.missing}
					{#if file.whole === null}
						<Button size="sm" variant="secondary" disabled={busy || !merge.left(path)} onclick={() => merge.chooseAll(path, "ours")}>Take ours</Button>
						<Button size="sm" variant="secondary" disabled={busy || !merge.left(path)} onclick={() => merge.chooseAll(path, "theirs")}>Take theirs</Button>
						<Button size="sm" variant="secondary" disabled={busy || !merge.left(path)} onclick={() => merge.chooseAll(path, "both")}>Take both</Button>
					{/if}
					<Button size="sm" variant="ghost" disabled={busy} onclick={() => (file.whole === null ? merge.editWhole(path) : merge.stopWhole(path))}>{file.whole === null ? "Edit whole file" : "Back to the conflicts"}</Button>
					{#if merge.dirty(path)}<Button size="sm" variant="ghost" disabled={busy} onclick={() => merge.reset(path)}>Start over</Button>{/if}
				{/if}
			{/snippet}
		</ThreeWay>
	</div>
</section>

{#snippet other()}
	{#if !path || !file || file.loading}
		<div class="p-c2 waiting"><Spinner />Reading the file…</div>
	{:else if file.error}
		<Banner tone="red">{file.error}</Banner>
	{:else if file.missing}
		<p class="p-c2 note">{path} was deleted on one side and changed on the other. Committing the merge leaves it deleted; to keep it, ask the agent to resolve the conflicts instead.</p>
	{:else if file.binary}
		<p class="p-c2 note">{path} is not a text file, or too large to edit here. Committing the merge keeps it as it is in the worktree (this branch's version).</p>
	{:else if file.whole !== null}
		<label class="whole">
			<span class="p-c3">The whole file. Remove every conflict marker before committing.</span>
			<span class="p-input"><textarea value={file.whole} disabled={busy} spellcheck="false" data-manual-merge-whole oninput={(event) => merge.setWhole(path, event.currentTarget.value)}></textarea></span>
		</label>
	{/if}
{/snippet}

<style>
	.merge {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2) var(--s3);
		padding: var(--s3) var(--s4);
		box-shadow: inset 0 -1px 0 var(--line);
	}
	.intro {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 240px;
	}
	.intro h2 {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.intro p,
	.note {
		margin: 0;
	}
	.waiting {
		display: flex;
		align-items: center;
		gap: var(--s2);
		font-size: var(--text-sm);
	}
	.whole {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		font-size: var(--text-sm);
	}
	.whole .p-input {
		height: auto;
		padding: var(--s2);
	}
	.whole textarea {
		width: 100%;
		min-height: 360px;
		resize: vertical;
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
</style>
