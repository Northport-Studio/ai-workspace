<script lang="ts">
	/*
	 * A merge conflict settled side by side on Pane's `.p-conflict` (F27): ours and theirs above, the result below,
	 * each conflict marked in all three and accepted from its side. The host keeps the model (`conflictModel`,
	 * `acceptConflict` in ./conflicts.ts) and passes it back in. Alt+Up/Down move between open conflicts, Alt+1 / 2 / 3
	 * accept ours, theirs or both, Mod+S finishes once every conflict is resolved.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { allResolved, nextConflict, resolvedCount, textLines, type AcceptSide, type ConflictRegion, type LineRange } from "./conflicts.ts";

	interface Props {
		path: string;
		ours: string;
		theirs: string;
		base?: string;
		result: string;
		conflicts: ConflictRegion[];
		/** Pane heads: the branch names. */
		oursLabel?: string;
		theirsLabel?: string;
		onAccept: (id: string, side: AcceptSide) => void;
		/** Shows "Edit" on the result: the result as text, every keystroke sent back. */
		onChange?: (result: string) => void;
		onDone?: () => void;
		/** Extra buttons in the result head. */
		toolbar?: Snippet;
		disabled?: boolean;
		class?: string;
	}

	let { path, ours, theirs, base, result, conflicts, oursLabel = "Ours", theirsLabel = "Theirs", onAccept, onChange, onDone, toolbar, disabled = false, class: klass = "" }: Props = $props();

	let current = $state<string | null>(null); // ui-state: the conflict the keys act on
	let editing = $state(false); // ui-state: the result is open as text
	let root = $state<HTMLElement>(); // ui-state: to scroll a conflict into view

	type Pane = "ours" | "theirs" | "result";
	type Segment = { lines: { n: number; text: string }[]; region?: ConflictRegion };

	const done = $derived(allResolved(conflicts));
	const count = $derived(resolvedCount(conflicts));
	const active = $derived(current && conflicts.some((c) => c.id === current && !c.resolved) ? current : (conflicts.find((c) => !c.resolved)?.id ?? null));

	/** A pane's lines cut into plain stretches and conflicts. */
	function segments(text: string, pane: Pane): Segment[] {
		const key = pane === "ours" ? "oursRange" : pane === "theirs" ? "theirsRange" : "resultRange";
		const all = textLines(text);
		const out: Segment[] = [];
		let at = 0;
		const push = (range: LineRange, region?: ConflictRegion) => {
			const lines = all.slice(range[0], range[1]).map((t, k) => ({ n: range[0] + k + 1, text: t }));
			if (lines.length || region) out.push({ lines, region });
		};
		for (const region of [...conflicts].sort((a, b) => a[key][0] - b[key][0])) {
			const [s, e] = region[key];
			if (s > at) push([at, s]);
			push([s, e], region);
			at = Math.max(at, e);
		}
		if (at < all.length) push([at, all.length]);
		return out;
	}

	function go(dir: 1 | -1) {
		const next = nextConflict(conflicts, active, dir);
		if (!next) return;
		current = next;
		queueMicrotask(() => root?.querySelector(`[data-conflict="${next}"]`)?.scrollIntoView({ block: "nearest" }));
	}

	function accept(id: string, side: AcceptSide) {
		if (disabled) return;
		onAccept(id, side);
		current = nextConflict(conflicts, id, 1);
	}

	function keydown(e: KeyboardEvent) {
		if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
			e.preventDefault();
			go(e.key === "ArrowUp" ? -1 : 1);
		} else if (e.altKey && active && ["1", "2", "3"].includes(e.key)) {
			e.preventDefault();
			accept(active, e.key === "1" ? "ours" : e.key === "2" ? "theirs" : "both");
		} else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
			e.preventDefault();
			if (done) onDone?.();
		}
	}
</script>

{#snippet lines(list: { n: number; text: string }[])}
	{#each list as line (line.n)}
		<div class="p-cl"><span class="ln">{line.n}</span><span class="gm"></span><span class="tx">{line.text}</span></div>
	{/each}
{/snippet}

{#snippet side(pane: "ours" | "theirs", text: string, label: string)}
	<div class="p-conflict-pane" role="region" aria-label={pane === "ours" ? "Ours" : "Theirs"} data-conflict-pane={pane}>
		<div class="p-conflict-head">{pane === "ours" ? "Ours" : "Theirs"} <span class="p-c3">{label}</span></div>
		<div class="p-editor overflow-auto">
			<div class="p-editor-lines">
				{#each segments(text, pane) as seg, k (k)}
					{#if seg.region}
						{@const r = seg.region}
						<div class="p-conflict-hunk {pane}" class:is-resolved={r.resolved} data-conflict={r.id} aria-current={r.id === active ? "true" : undefined}>{@render lines(seg.lines)}</div>
						{#if !r.resolved}
							<div class="p-conflict-accept">
								{#if pane === "ours"}
									<button type="button" {disabled} title="Alt+1" onclick={() => accept(r.id, "ours")}>Accept ours</button>
								{:else}
									<button type="button" {disabled} title="Alt+2" onclick={() => accept(r.id, "theirs")}>Accept theirs</button>
									<button type="button" {disabled} title="Alt+3" onclick={() => accept(r.id, "both")}>Accept both</button>
								{/if}
							</div>
						{/if}
					{:else}
						{@render lines(seg.lines)}
					{/if}
				{/each}
			</div>
		</div>
	</div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="p-conflict {klass}" bind:this={root} role="group" aria-label="Resolve conflicts in {path}" data-conflict-editor={path} data-base={base === undefined ? undefined : ""} onkeydown={keydown}>
	{@render side("ours", ours, oursLabel)}
	{@render side("theirs", theirs, theirsLabel)}
	<div class="p-conflict-pane result" role="region" aria-label="Result">
		<div class="p-conflict-head">
			Result <span class="p-c3 font-mono">{path}</span>
			<span class="p-conflict-count" aria-live="polite">{count} of {conflicts.length} resolved</span>
			{#if toolbar}{@render toolbar()}{/if}
			{#if onChange}<button type="button" class="p-btn sm" aria-pressed={editing} {disabled} onclick={() => (editing = !editing)}>{editing ? "Conflicts" : "Edit"}</button>{/if}
			<button type="button" class="p-btn sm" disabled={done} title="Alt+Up" onclick={() => go(-1)}><Icon name="chevron-up" size={14} />Previous</button>
			<button type="button" class="p-btn sm" disabled={done} title="Alt+Down" onclick={() => go(1)}><Icon name="chevron-down" size={14} />Next</button>
			{#if onDone}<button type="button" class="p-btn primary sm" disabled={!done || disabled} title={done ? "Mod+S" : "Resolve every conflict first"} onclick={() => onDone()}>Done</button>{/if}
		</div>
		{#if editing && onChange}
			<textarea class="p-editor min-h-0 flex-1 resize-none border-0 px-3 py-1.5 outline-none" aria-label="Result of {path}" spellcheck="false" value={result} {disabled} oninput={(e) => onChange(e.currentTarget.value)}></textarea>
		{:else}
			<div class="p-editor overflow-auto">
				<div class="p-editor-lines">
					{#each segments(result, "result") as seg, k (k)}
						{#if seg.region}
							<div class="p-conflict-hunk {seg.region.resolved ? 'is-resolved' : 'ours'}" data-conflict={seg.region.id}>{@render lines(seg.lines)}</div>
						{:else}
							{@render lines(seg.lines)}
						{/if}
					{/each}
				</div>
			</div>
		{/if}
	</div>
</div>
