<script lang="ts" module>
	export interface CommitPickerItem {
		sha: string;
		short: string;
		message: string;
		author: string;
		/** Relative time, already formatted: "2h ago". */
		when: string;
	}
</script>

<script lang="ts">
	import { plural } from "../../src/format.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import DragHandle from "../resource/DragHandle.svelte";
	import { resourceDrag } from "../resource/view.ts";
	import { rovingKeydown } from "./roving.ts";

	interface Props {
		/** The repository they are in: its commits then drag as references. */
		repoId?: string;
		commits: CommitPickerItem[];
		/** "all", "uncommitted", a commit sha, or `range:<oldest>..<newest>` for a span of commits. */
		selected: string;
		/** Number of changed files not yet committed; 0 hides the pinned row. */
		dirtyCount: number;
		/** `extend`: Shift-click, which selects the span from the commit selected before to this one. */
		onselect: (value: string, extend?: boolean) => void;
	}

	let { commits, selected, dirtyCount, onselect, repoId }: Props = $props();

	const ROW = "flex min-h-9 w-full flex-col justify-center gap-0.5 rounded-(--r-2) border-none px-2.5 py-1.5 text-left transition-colors duration-150";
	/** The commits a span selects: one contiguous run of the list, whichever end it was written from. */
	const span = $derived.by(() => {
		if (!selected.startsWith("range:")) return null;
		const ends = selected.slice(6).split("..").map((sha) => commits.findIndex((commit) => commit.sha === sha));
		if (ends.some((at) => at < 0)) return null;
		return new Set(commits.slice(Math.min(...ends), Math.max(...ends) + 1).map((commit) => commit.sha));
	});
	const isSelected = (value: string) => selected === value || !!span?.has(value);
	const row = (value: string) => cx(ROW, "group relative", isSelected(value) ? "bg-accent-subtle" : "bg-transparent hover:bg-(--hover)");
</script>

<div class="flex flex-col gap-0.5" role="listbox" aria-label="Changes" aria-multiselectable="true" tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=option]")} data-commit-picker>
	{#if dirtyCount > 0}
		<button type="button" role="option" aria-selected={selected === "uncommitted"} class={row("uncommitted")} onclick={() => onselect("uncommitted")} data-commit-row="uncommitted">
			<span class="flex items-center gap-2">
				<Icon name="pencil" size={16} class="flex-none text-warn-text" />
				<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium text-fg">Uncommitted</span>
				<span class="flex-none text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)" title="{dirtyCount} {dirtyCount === 1 ? 'file' : 'files'}">{dirtyCount}</span>
			</span>
		</button>
	{/if}
	<button type="button" role="option" aria-selected={selected === "all"} class={row("all")} onclick={() => onselect("all")} data-commit-row="all">
		<span class="flex items-center gap-2">
			<Icon name="layers" size={16} class="flex-none text-(--text-2)" />
			<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium text-fg">All changes</span>
			<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{plural(commits.length, "commit")}</span>
		</span>
	</button>
	{#each commits as commit (commit.sha)}
		<button
			type="button"
			role="option"
			aria-selected={isSelected(commit.sha)}
			class={row(commit.sha)}
			title={`${commit.author}, ${commit.when}. Shift-click another commit to see the commits between together.`}
			data-commit-row={commit.sha}
			{...repoId ? resourceDrag({ kind: "repo-commit", id: commit.sha, label: `${commit.short} ${commit.message}`, repo: { repoId, ref: { type: "commit", name: commit.sha } } }) : {}}
			onmousedown={(e) => e.shiftKey && e.preventDefault()}
			onclick={(e) => onselect(commit.sha, e.shiftKey)}
		>
			{#if repoId}<DragHandle />{/if}
			<span class="flex items-center gap-2">
				<Icon name="git-commit-horizontal" size={16} class="flex-none text-(--text-2)" />
				<span class="flex-none font-mono text-(length:--text-sm)/(--lh) text-fg">{commit.short}</span>
				<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-fg">{commit.message}</span>
			</span>
		</button>
	{:else}
		<span class="px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">No commits yet</span>
	{/each}
</div>
