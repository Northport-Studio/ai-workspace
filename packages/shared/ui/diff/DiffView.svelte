<script lang="ts" module>
	export type DiffMode = "unified" | "split";
	export type DiffSide = "old" | "new";
	/** An open thread on a line: `line` is the number on `side`. */
	export interface DiffComment {
		line: number;
		side: DiffSide;
		threadId: string;
	}
</script>

<script lang="ts">
	/*
	 * One file's diff on Pane's `.p-diff` (F27): hunks in a table, unified or split, unchanged stretches folded,
	 * changed words marked, a comment `+` in the gutter and the threads under their lines. `n`/`p` move between
	 * changes, `c` comments on the focused line, Enter on a fold opens it, Mod+Shift+M switches the mode.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { diffStat, foldRows, nextChange, splitRows, wordPieces, type DiffHunk, type DiffViewLine } from "./hunks.ts";

	interface Props {
		hunks: DiffHunk[];
		path: string;
		mode?: DiffMode;
		/** Unchanged lines kept around each change before the rest folds; `false` shows every line. */
		collapseUnchanged?: number | false;
		comments?: DiffComment[];
		/** Lines added and removed, for the head; counted from the hunks when not given. */
		stat?: { add: number; del: number };
		/** Shows the comment `+` on each line. */
		onComment?: (line: number, side: DiffSide) => void;
		onExpand?: (hunkIndex: number) => void;
		/** Shows the unified / split switch in the head. */
		onMode?: (mode: DiffMode) => void;
		/** A comment thread, drawn under its line. */
		thread?: Snippet<[string]>;
		/** Buttons at the end of the head. */
		fileActions?: Snippet;
		/** No file head (the host draws its own). */
		headless?: boolean;
		class?: string;
	}

	let { hunks, path, mode = "unified", collapseUnchanged = 3, comments = [], stat, onComment, onExpand, onMode, thread, fileActions, headless = false, class: klass = "" }: Props = $props();

	let opened = $state<Set<string>>(new Set()); // ui-state: the folds opened here (`hunk:from`)
	let focus = $state<{ hunk: number; line: number } | null>(null); // ui-state: the line `n`, `p` and `c` act on
	let root = $state<HTMLElement>(); // ui-state: to move focus to a line

	const counts = $derived(stat ?? diffStat(hunks));
	const sideOf = (l: DiffViewLine): DiffSide => (l.kind === "del" ? "old" : "new");
	const numberOf = (l: DiffViewLine) => (l.kind === "del" ? l.old : (l.new ?? l.old));
	const threadsOf = (l: DiffViewLine | null) => (l ? comments.filter((c) => c.side === sideOf(l) && c.line === numberOf(l)) : []);
	const rowsOf = (h: DiffHunk, hi: number) =>
		collapseUnchanged === false ? foldRows(h.lines, 0, true) : foldRows(h.lines, collapseUnchanged, false).flatMap((r) => (r.type === "fold" && opened.has(`${hi}:${r.from}`) ? h.lines.slice(r.from, r.from + r.count).map((line, k) => ({ type: "line" as const, line, index: r.from + k })) : [r]));

	function expand(hi: number, from: number) {
		opened = new Set([...opened, `${hi}:${from}`]);
		onExpand?.(hi);
	}

	function focusLine(at: { hunk: number; line: number }) {
		focus = at;
		queueMicrotask(() => root?.querySelector<HTMLElement>(`[data-at="${at.hunk}:${at.line}"]`)?.focus());
	}

	function keydown(e: KeyboardEvent) {
		const mod = e.metaKey || e.ctrlKey;
		if (mod && e.shiftKey && e.key.toLowerCase() === "m" && onMode) {
			e.preventDefault();
			onMode(mode === "unified" ? "split" : "unified");
			return;
		}
		if (mod || e.altKey || (e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
		if (e.key === "n" || e.key === "p") {
			const next = nextChange(hunks, focus, e.key === "n" ? 1 : -1);
			if (!next) return;
			e.preventDefault();
			// A change inside a fold opens the fold first.
			const fold = rowsOf(hunks[next.hunk]!, next.hunk).find((r) => r.type === "fold" && next.line >= r.from && next.line < r.from + r.count);
			if (fold && fold.type === "fold") expand(next.hunk, fold.from);
			focusLine(next);
		} else if (e.key === "c" && focus && onComment) {
			const line = hunks[focus.hunk]?.lines[focus.line];
			const n = line && numberOf(line);
			if (line && n !== undefined) {
				e.preventDefault();
				onComment(n, sideOf(line));
			}
		}
	}
</script>

{#snippet text(line: DiffViewLine)}
	{#if line.words?.length}{#each wordPieces(line.text, line.words) as piece, k (k)}{#if piece.mark}<mark>{piece.text}</mark>{:else}{piece.text}{/if}{/each}{:else if line.html !== undefined}{@html line.html}{:else}{line.text}{/if}
{/snippet}

{#snippet gutter(line: DiffViewLine)}
	<td class="p-diff-gut">
		{#if onComment && numberOf(line) !== undefined}
			<button type="button" tabindex="-1" aria-label="Comment on line {numberOf(line)}" data-diff-comment onclick={() => onComment(numberOf(line)!, sideOf(line))}><Icon name="plus" size={12} /></button>
		{/if}
	</td>
{/snippet}

{#snippet threads(list: DiffComment[], span: number)}
	{#if thread}
		{#each list as c (c.threadId)}
			<tr><td colspan={span} class="p-diff-thread" data-diff-thread={c.threadId}>{@render thread(c.threadId)}</td></tr>
		{/each}
	{/if}
{/snippet}

{#snippet half(line: DiffViewLine | null, side: DiffSide, at: string | undefined, hi: number, index: number)}
	<table class="p-diff-hunk">
		<colgroup><col class="ln" /><col class="gut" /><col /></colgroup>
		<tbody>
			{#if line}
				<tr
					class="p-dl {line.kind}"
					class:is-commented={threadsOf(line).length > 0}
					tabindex={focus?.hunk === hi && focus.line === index ? 0 : -1}
					data-at={at}
					data-diff-line={side === "old" ? line.old : line.new}
					data-diff-side={side}
					onfocus={() => (focus = { hunk: hi, line: index })}
				>
					<td class="ln">{(side === "old" ? line.old : line.new) ?? ""}</td>
					{@render gutter(line)}
					<td class="tx">{@render text(line)}</td>
				</tr>
			{:else}
				<tr class="p-dl empty"><td class="ln"></td><td></td><td class="tx"></td></tr>
			{/if}
		</tbody>
	</table>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="p-diff {klass}" bind:this={root} onkeydown={keydown} role="group" aria-label="Diff of {path}" data-diff-mode={mode}>
	<div class="p-diff-file" role="region" aria-label={path}>
		{#if !headless}
			<div class="p-diff-head">
				<Icon name="file-code" size={14} />
				<span class="p-diff-path" title={path}>{path}</span>
				<span class="p-diffstat"><span class="add">+{counts.add}</span><span class="del">-{counts.del}</span></span>
				{#if onMode}
					<button type="button" class="p-ib" aria-label={mode === "unified" ? "Split view" : "Unified view"} title="{mode === 'unified' ? 'Split' : 'Unified'} (Mod+Shift+M)" onclick={() => onMode(mode === "unified" ? "split" : "unified")}>
						<Icon name={mode === "unified" ? "columns-2" : "rows-2"} size={16} />
					</button>
				{/if}
				{#if fileActions}{@render fileActions()}{/if}
			</div>
		{/if}
		{#each hunks as hunk, hi (hi)}
			{@const rows = rowsOf(hunk, hi)}
			{#if mode === "unified"}
				<table class="p-diff-hunk" data-diff-hunk={hi}>
					<colgroup><col class="ln" /><col class="ln" /><col class="gut" /><col /></colgroup>
					<tbody>
						<tr class="p-dl hh"><td colspan="4" class="tx">{hunk.header}</td></tr>
						{#each rows as row (row.type === "fold" ? `f${row.from}` : row.index)}
							{#if row.type === "fold"}
								<tr class="p-diff-fold" tabindex="0" data-diff-fold={row.from} onclick={() => expand(hi, row.from)} onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), expand(hi, row.from))}>
									<td colspan="4"><Icon name="chevrons-up-down" size={14} /> {row.count} unchanged lines</td>
								</tr>
							{:else}
								{@const line = row.line}
								<tr
									class="p-dl {line.kind}"
									class:is-commented={threadsOf(line).length > 0}
									tabindex={(focus ? focus.hunk === hi && focus.line === row.index : hi === 0 && row.index === 0) ? 0 : -1}
									data-at="{hi}:{row.index}"
									data-diff-line={numberOf(line)}
									data-diff-side={sideOf(line)}
									onfocus={() => (focus = { hunk: hi, line: row.index })}
								>
									<td class="ln">{line.old ?? ""}</td>
									<td class="ln">{line.new ?? ""}</td>
									{@render gutter(line)}
									<td class="tx">{@render text(line)}</td>
								</tr>
								{@render threads(threadsOf(line), 4)}
							{/if}
						{/each}
					</tbody>
				</table>
			{:else}
				{@const split = splitRows(hunk.lines)}
				<table class="p-diff-hunk" data-diff-hunk={hi}>
					<colgroup><col /><col /></colgroup>
					<tbody>
						<tr class="p-dl hh"><td colspan="2" class="tx">{hunk.header}</td></tr>
						{#each split as row (row.index)}
							<tr>
								<td>{@render half(row.left, "old", row.left && row.left.kind !== "ctx" ? `${hi}:${row.index}` : undefined, hi, row.index)}</td>
								<td>{@render half(row.right, "new", row.left?.kind === "ctx" || !row.left ? `${hi}:${row.right ? hunk.lines.indexOf(row.right) : row.index}` : undefined, hi, row.right ? hunk.lines.indexOf(row.right) : row.index)}</td>
							</tr>
							{@render threads([...threadsOf(row.left), ...(row.right !== row.left ? threadsOf(row.right) : [])], 2)}
						{/each}
					</tbody>
				</table>
			{/if}
		{/each}
	</div>
</div>
