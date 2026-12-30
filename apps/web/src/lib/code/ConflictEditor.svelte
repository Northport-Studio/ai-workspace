<script lang="ts">
	/*
	 * A merge's conflicts resolved by hand, in the Changes tab: the files in conflict on the left, the open file's
	 * conflicts on the right, each settled by picking a side, both, or writing the result. What it does lives in
	 * `ManualMerge`; this lays it out. Its clashes are Pane's conflict pieces (ConflictHunk on `.p-conflict-hunk`,
	 * F27); the three-pane Pane ConflictEditor does not fit here, as a hunk can be written by hand or taken diff3-style.
	 */
	import { Banner, Button, ConflictContext, ConflictHunk, Icon, Select, Spinner, Status, type DiffLine, type HunkPick } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import { lineDiff } from "@yard/shared/merge";
	import type { ConflictChoice } from "./conflict-markers.ts";
	import type { ManualMerge } from "./manual-merge.svelte.ts";

	interface Props {
		merge: ManualMerge;
		/** This worktree's branch, and the base merged into it. */
		branch: string;
		base: string;
		/** Aborting is under way. */
		aborting?: boolean;
		onabort: () => void;
	}

	let { merge, branch, base, aborting = false, onabort }: Props = $props();

	const path = $derived(merge.selected);
	const file = $derived(merge.file(path));
	const parts = $derived(merge.parts(path));
	const total = $derived(parts.filter((part) => part.kind === "conflict").length);
	const busy = $derived(merge.finishing || aborting || !!file?.saving);
	const paths = $derived([...merge.files.keys()]);

	const split = (text: string): string[] => (text ? text.replace(/\r?\n$/, "").split(/\r?\n/) : []);
	/** One side's lines against where both started, when the file has it (diff3); otherwise just its lines. */
	const sideLines = (side: string, from: string | null): DiffLine[] =>
		from === null ? split(side).map((text) => ({ type: "ctx", text })) : lineDiff(split(from), split(side)).map((line) => ({ type: line.op === "keep" ? "ctx" : line.op, text: line.text.replace(/\r?\n$/, "") }));
	const pickOf = (choice: ConflictChoice | undefined): HunkPick => (choice === undefined ? null : typeof choice === "object" ? "custom" : choice === "both-theirs-first" ? "both" : choice);
	const textOf = (choice: ConflictChoice | undefined): string => (typeof choice === "object" ? choice.text : "");

	function state(item: string): { tone: "ok" | "danger" | "info"; label: string } {
		const left = merge.left(item);
		const entry = merge.file(item);
		if (entry?.binary) return { tone: "info", label: "Kept as is" };
		if (entry?.missing) return { tone: "info", label: "Deleted on one side" };
		if (left > 0) return { tone: "danger", label: plural(left, "conflict") };
		return merge.dirty(item) ? { tone: "info", label: "Not saved" } : { tone: "ok", label: "Resolved" };
	}
</script>

<!-- Laid out by its own width, not the window's: narrow, the files are picked from a list box over the file. -->
<section class="@container flex min-w-0 flex-col" data-manual-merge aria-label="Resolve conflicts">
	<header class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-3 max-sm:px-4">
		<div class="flex min-w-[240px] flex-1 flex-col gap-0.5">
			<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg">Resolve conflicts with {base}</h2>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Pick what to keep for each conflict, or edit the result. Nothing is committed until you commit the merge.</p>
		</div>
		<span class="p-conflict-count" data-manual-merge-left>{merge.ready ? "Every conflict is resolved" : `${plural(merge.unresolved, "file")} to resolve`}</span>
		<Button size="sm" variant="secondary" loading={aborting} disabled={merge.finishing} onclick={() => onabort()}>Abort merge</Button>
		<Button size="sm" variant="primary" loading={merge.finishing} disabled={!merge.ready || aborting} onclick={() => void merge.finish()}>Commit merge</Button>
	</header>

	<div class="grid min-w-0 grid-cols-1 @min-[720px]:grid-cols-[240px_minmax(0,1fr)]">
		<div class="border-b border-line p-3 @min-[720px]:hidden">
			<Select label="File in conflict" hideLabel full value={path ?? ""} options={paths.map((item) => ({ value: item, label: item, hint: state(item).label }))} onchange={(value) => (merge.selected = value)} />
		</div>
		<nav class="hidden flex-col gap-0.5 border-r border-line p-2 @min-[720px]:flex" aria-label="Files in conflict">
			{#each paths as item (item)}
				{@const status = state(item)}
				<button
					type="button"
					class={["flex w-full flex-col items-start gap-0.5 rounded-(--r-2) border-none px-2.5 py-2 text-left transition-colors duration-150", item === path ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)"]}
					aria-current={item === path ? "true" : undefined}
					data-manual-merge-file={item}
					onclick={() => (merge.selected = item)}
				>
					<span class="flex w-full items-center gap-2">
						<Icon name="file" size={14} />
						<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium text-fg">{item.split("/").pop()}</span>
					</span>
					<span class="w-full truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{item}</span>
					<Status variant="plain" tone={status.tone} label={status.label} />
				</button>
			{/each}
		</nav>

		<div class="flex min-w-0 flex-col gap-3 p-3 @min-[720px]:p-5" data-manual-merge-open={path ?? ""}>
			{#if !path || !file || file.loading}
				<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Reading the file…</div>
			{:else if file.error}
				<Banner tone="red">{file.error}</Banner>
			{:else if file.missing}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{path} was deleted on one side and changed on the other. Committing the merge leaves it deleted; to keep it, ask the agent to resolve the conflicts instead.</p>
			{:else if file.binary}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{path} is not a text file, or too large to edit here. Committing the merge keeps it as it is in the worktree (this branch's version).</p>
			{:else}
				<div class="flex flex-wrap items-center gap-1.5" data-manual-merge-actions>
					<span class="mr-1 font-mono text-(length:--text-sm)/(--lh) text-fg">{path}</span>
					<span class="flex-1"></span>
					{#if file.whole === null}
						<Button size="sm" variant="secondary" disabled={busy || total === 0} onclick={() => merge.chooseAll(path, "ours")}>Keep yours</Button>
						<Button size="sm" variant="secondary" disabled={busy || total === 0} onclick={() => merge.chooseAll(path, "theirs")}>Keep theirs</Button>
						<Button size="sm" variant="secondary" disabled={busy || total === 0} onclick={() => merge.chooseAll(path, "both")}>Keep both</Button>
					{/if}
					<Button size="sm" variant="ghost" disabled={busy} onclick={() => (file.whole === null ? merge.editWhole(path) : merge.stopWhole(path))}>{file.whole === null ? "Edit whole file" : "Back to the conflicts"}</Button>
				</div>

				{#if file.whole !== null}
					<label class="flex flex-col gap-1.5">
						<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">The whole file. Remove every conflict marker before committing.</span>
						<textarea
							class="p-editor min-h-[360px] w-full resize-y rounded-(--r-3) px-3 py-2.5 outline-none"
							style:box-shadow="0 0 0 1px var(--line-strong)"
							value={file.whole}
							disabled={busy}
							spellcheck="false"
							data-manual-merge-whole
							oninput={(event) => merge.setWhole(path, event.currentTarget.value)}
						></textarea>
					</label>
				{:else if total === 0}
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">No conflict markers left in this file.{merge.dirty(path) ? " Save it, or commit the merge to save it with the others." : ""}</p>
				{:else}
					<div class="flex flex-col gap-2" data-manual-merge-hunks>
						{#each parts as part, i (i)}
							{#if part.kind === "conflict"}
								<ConflictHunk
									number={part.index + 1}
									{total}
									ours={{ label: branch, lines: sideLines(part.ours, part.base) }}
									theirs={{ label: base, lines: sideLines(part.theirs, part.base) }}
									pick={pickOf(file.picks[part.index])}
									text={textOf(file.picks[part.index])}
									editing={file.editing === part.index}
									disabled={busy}
									onpick={(pick) => merge.choose(path, part.index, pick)}
									onedit={() => merge.editConflict(path, part.index)}
									ontext={(text) => merge.setConflictText(path, part.index, text)}
								/>
							{:else if part.text.trim()}
								<ConflictContext kind="same" lines={split(part.text)} />
							{/if}
						{/each}
					</div>
				{/if}

				<div class="sticky bottom-0 flex flex-wrap items-center gap-2.5 border-t border-line bg-bg py-2.5" data-manual-merge-save>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{merge.left(path) ? `${plural(merge.left(path), "conflict")} left in this file` : merge.dirty(path) ? "Resolved, not saved yet" : "Saved"}</span>
					<span class="flex-1"></span>
					{#if merge.dirty(path)}<Button size="sm" variant="ghost" disabled={busy} onclick={() => merge.reset(path)}>Start over</Button>{/if}
					<Button size="sm" variant="secondary" loading={file.saving} disabled={!merge.dirty(path) || busy} onclick={() => void merge.save(path)}>Save file</Button>
				</div>
			{/if}
		</div>
	</div>
</section>
