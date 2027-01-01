<script lang="ts">
	/*
	 * Conflict mode (A23): the files in conflict on the left, the open one's clashes on the right, each shown three
	 * ways (ours, where both started, theirs) on Pane's conflict pieces (`.p-conflict-head`, `.p-conflict-hunk`,
	 * `.p-conflict-accept`) and settled with Take ours / Take theirs / Take both / Edit, then "Mark resolved". On a
	 * phone one clash at a time, as a card with Previous and Next. Stateless: the hunks come from `three-way.ts`, the
	 * picks from the system that owns them (`ConflictReview` for a saved file, `ManualMerge` for a merge).
	 */
	import type { Snippet } from "svelte";
	import { plural } from "@yard/shared";
	import { Button, Icon, Select, Status } from "@yard/shared/ui";
	import { conflictsOf, nextOpen, PICKED, progress, stepCard, takenLines, type ThreeWayConflict, type ThreeWayFile, type ThreeWayHunk, type ThreeWayPick } from "./three-way.ts";

	interface Props {
		/** The files in conflict, for the list on the left; leave it out when the page lists them itself. */
		files?: ThreeWayFile[];
		selected?: string | null;
		onselect?: (id: string) => void;
		/** The open file's path. */
		path: string;
		oursLabel: string;
		theirsLabel: string;
		hunks: ThreeWayHunk[];
		pickOf: (index: number) => ThreeWayPick;
		textOf: (index: number) => string;
		/** The clash whose result is being written by hand. */
		editing?: number | null;
		disabled?: boolean;
		/** Viewers look; editors take sides. */
		canEdit?: boolean;
		ontake: (index: number, side: "ours" | "theirs" | "both") => void;
		onedit: (index: number) => void;
		ontext: (index: number, text: string) => void;
		/** "Mark resolved": writes the result. Enabled once every clash is decided (or `canResolve` says so). */
		onresolve?: () => void;
		resolveLabel?: string;
		canResolve?: boolean;
		resolving?: boolean;
		/** Said beside the button instead of "2 of 3 decided". */
		footnote?: string;
		/** One clash at a time, as cards. */
		phone?: boolean;
		/** Above the clashes: what happened, banners. */
		intro?: Snippet;
		/** Buttons in the file's head (whole-file choices, Ask the agent, Abort merge). */
		toolbar?: Snippet;
		/** Drawn instead of the clashes (the whole file being edited, a picture, a deleted file). */
		body?: Snippet;
		/** Below the clashes, above "Mark resolved" (the result as the picks make it). */
		after?: Snippet;
	}

	let {
		files,
		selected = null,
		onselect,
		path,
		oursLabel,
		theirsLabel,
		hunks,
		pickOf,
		textOf,
		editing = null,
		disabled = false,
		canEdit = true,
		ontake,
		onedit,
		ontext,
		onresolve,
		resolveLabel = "Mark resolved",
		canResolve,
		resolving = false,
		footnote,
		phone = false,
		intro,
		toolbar,
		body,
		after,
	}: Props = $props();

	let card = $state(0); // ui-state: the clash shown on a phone

	const clashes = $derived(conflictsOf(hunks));
	const picks = $derived(clashes.map((clash) => pickOf(clash.index)));
	const done = $derived(progress(picks));
	const ready = $derived(canResolve ?? done.done);
	const shown = $derived(clashes[Math.min(card, Math.max(clashes.length - 1, 0))] ?? null);
	const hasBase = $derived(clashes.some((clash) => clash.base !== null));

	function take(clash: ThreeWayConflict, side: "ours" | "theirs" | "both") {
		ontake(clash.index, side);
		if (phone) {
			const after = clashes.map((c) => (c.index === clash.index ? side : pickOf(c.index)));
			card = nextOpen(after, clashes.indexOf(clash));
		}
	}

	function keydown(event: KeyboardEvent) {
		if (!phone || !clashes.length) return;
		if (event.key === "ArrowLeft") card = stepCard(card, clashes.length, -1);
		else if (event.key === "ArrowRight") card = stepCard(card, clashes.length, 1);
	}
</script>

{#snippet lines(list: string[], from = 1)}
	<div class="p-editor-lines">
		{#each list as text, i (i)}
			<div class="p-cl"><span class="ln">{from + i}</span><span class="gm"></span><span class="tx">{text}</span></div>
		{/each}
		{#if !list.length}<p class="p-c3 empty">No lines</p>{/if}
	</div>
{/snippet}

{#snippet column(key: "ours" | "base" | "theirs", label: string, list: string[], pick: ThreeWayPick)}
	<div class={["col", key !== "base" && `p-conflict-hunk ${key}`, (pick === key || (pick === "both" && key !== "base")) && "is-resolved"]} data-hunk-side={key}>
		<div class="col-head"><span class="tag">{key === "ours" ? "Ours" : key === "theirs" ? "Theirs" : "Base"}</span><span class="p-ell p-c3">{label}</span></div>
		<div class="p-editor col-body">{@render lines(list)}</div>
	</div>
{/snippet}

{#snippet actions(clash: ThreeWayConflict, pick: ThreeWayPick, stacked: boolean)}
	<div class={["p-conflict-accept take", stacked && "stacked"]} role="group" aria-label="Settle conflict {clash.index + 1}">
		{#each [["ours", "Take ours"], ["theirs", "Take theirs"], ["both", "Take both"]] as const as [side, label] (side)}
			<button type="button" class={[pick === side && "is-on"]} disabled={disabled || !canEdit} aria-pressed={pick === side} data-hunk-pick={side} onclick={() => take(clash, side)}>{label}</button>
		{/each}
		<button type="button" class={[pick === "custom" && "is-on"]} disabled={disabled || !canEdit} aria-pressed={pick === "custom"} data-hunk-pick="custom" onclick={() => onedit(clash.index)}>Edit</button>
	</div>
{/snippet}

{#snippet clashView(clash: ThreeWayConflict, stacked: boolean)}
	{@const pick = pickOf(clash.index)}
	<section class={["clash", !pick && "is-open", stacked && "card"]} data-conflict-hunk={clash.index + 1} data-pick={pick ?? "none"} aria-label="Conflict {clash.index + 1} of {clashes.length}">
		<header class="p-conflict-head clash-head">
			<span>Conflict {clash.index + 1} of {clashes.length}</span>
			<Status variant="plain" tone={pick ? "ok" : "danger"} label={pick ? PICKED[pick] : "Not settled"} />
			{#if !stacked}<span class="p-right">{@render actions(clash, pick, false)}</span>{/if}
		</header>
		<div class={["sides", stacked ? "one" : hasBase ? "three" : "two"]}>
			{@render column("ours", oursLabel, clash.ours, pick)}
			{#if clash.base !== null}{@render column("base", "Where both started", clash.base, pick)}{/if}
			{@render column("theirs", theirsLabel, clash.theirs, pick)}
		</div>
		{#if editing === clash.index}
			<label class="edit">
				<span class="p-c3">Result for this conflict</span>
				<span class="p-input">
					<textarea value={textOf(clash.index)} disabled={disabled || !canEdit} spellcheck="false" data-hunk-text oninput={(event) => ontext(clash.index, event.currentTarget.value)}></textarea>
				</span>
			</label>
		{:else if stacked && pick}
			{@const result = takenLines(clash, pick, textOf(clash.index)) ?? []}
			<div class="col p-conflict-hunk is-resolved" data-hunk-result>
				<div class="col-head"><span class="tag">Result</span></div>
				<div class="p-editor col-body">{@render lines(result)}</div>
			</div>
		{/if}
		{#if stacked}{@render actions(clash, pick, true)}{/if}
	</section>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!-- Laid out by its own width too: in a narrow panel the files come from a list box and the sides stack. -->
<div class="frame">
<div class={["three-way", phone && "phone", !files && "solo"]} data-conflict-mode={phone ? "cards" : "three-way"} role="group" aria-label="Resolve conflicts in {path}" onkeydown={keydown}>
	{#if files}
		<div class="pick-file">
			<Select label="File in conflict" hideLabel full value={selected ?? ""} options={files.map((file) => ({ value: file.id, label: file.name, hint: file.state }))} onchange={(value) => onselect?.(value)} />
		</div>
		{#if !phone}
			<nav class="files" aria-label="Files in conflict" data-conflict-files>
				{#each files as file (file.id)}
					<button type="button" class="p-row file" aria-current={file.id === selected ? "true" : undefined} data-conflict-file={file.id} onclick={() => onselect?.(file.id)}>
						<span class="file-top"><Icon name="file" size={14} /><span class="p-ell">{file.name}</span></span>
						<span class="p-ell p-c3 mono">{file.sub}</span>
						<Status variant="plain" tone={file.tone} label={file.state} />
					</button>
				{/each}
			</nav>
		{/if}
	{/if}

	<div class="main" data-conflict-open={path}>
		<div class="head">
			<span class="p-ell mono">{path}</span>
			<span class="p-conflict-count" aria-live="polite" data-conflict-progress>{clashes.length ? `${done.decided} of ${done.total} decided` : ""}</span>
			<span class="grow"></span>
			{#if toolbar}{@render toolbar()}{/if}
		</div>
		{#if intro}{@render intro()}{/if}

		{#if body}
			{@render body()}
		{:else if !clashes.length}
			<p class="p-c3 none">No conflicts left in this file.</p>
		{:else if phone && shown}
			<div class="steps">
				<Button size="sm" variant="ghost" disabled={card <= 0} onclick={() => (card = stepCard(card, clashes.length, -1))}><Icon name="chevron-left" size={14} />Previous</Button>
				<span class="p-conflict-count" data-conflict-card={card + 1}>{card + 1} of {clashes.length}</span>
				<Button size="sm" variant="ghost" disabled={card >= clashes.length - 1} onclick={() => (card = stepCard(card, clashes.length, 1))}>Next<Icon name="chevron-right" size={14} /></Button>
			</div>
			{#key shown.index}{@render clashView(shown, true)}{/key}
		{:else}
			<div class="hunks" data-conflict-hunks>
				{#each hunks as hunk, i (i)}
					{#if hunk.kind === "conflict"}
						{@render clashView(hunk, false)}
					{:else if hunk.lines.some((line) => line.trim())}
						<div class="context" data-context={hunk.kind}>
							{#if hunk.kind === "merged"}<div class="p-c3 context-head">Merged by itself, from {hunk.from}</div>{/if}
							<div class="p-editor">{@render lines(hunk.lines.length > 6 ? [...hunk.lines.slice(0, 3), "⋯", ...hunk.lines.slice(-2)] : hunk.lines)}</div>
						</div>
					{/if}
				{/each}
			</div>
		{/if}
		{#if after && !body}{@render after()}{/if}

		{#if onresolve && canEdit}
			<div class="foot" data-conflict-save>
				<span class="p-c3">{footnote ?? (done.done ? "Every conflict is decided." : `${plural(done.total - done.decided, "conflict")} left`)}</span>
				<span class="grow"></span>
				<Button variant="primary" size="sm" disabled={!ready || disabled} loading={resolving} onclick={() => onresolve()}>{resolveLabel}</Button>
			</div>
		{/if}
	</div>
</div>
</div>

<style>
	.frame {
		container-type: inline-size;
		min-width: 0;
	}
	.pick-file {
		display: none;
	}
	.phone .pick-file {
		display: block;
	}
	@container (max-width: 719px) {
		.frame .three-way {
			grid-template-columns: minmax(0, 1fr);
		}
		.frame .files {
			display: none;
		}
		.frame .pick-file {
			display: block;
		}
		.frame .sides.three,
		.frame .sides.two {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.three-way {
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr);
		min-width: 0;
		min-height: 0;
	}
	.three-way.solo,
	.three-way.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.files {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: var(--s2);
		box-shadow: inset -1px 0 0 var(--line);
		min-width: 0;
		overflow: auto;
	}
	.file {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		height: auto;
		padding: var(--s2);
		text-align: left;
	}
	.file[aria-current="true"] {
		background: var(--press);
	}
	.file-top {
		display: flex;
		align-items: center;
		gap: var(--s2);
		width: 100%;
		font-weight: 500;
	}
	.mono {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.pick-file {
		padding: var(--s3);
		box-shadow: inset 0 -1px 0 var(--line);
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s4);
		min-width: 0;
	}
	.phone .main {
		padding: var(--s3);
	}
	.head,
	.foot,
	.steps {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	.grow {
		flex: 1;
	}
	.foot {
		position: sticky;
		bottom: 0;
		padding: var(--s2) 0;
		background: var(--bg);
		box-shadow: inset 0 1px 0 var(--line);
	}
	.steps {
		justify-content: space-between;
	}
	.hunks {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.clash {
		display: flex;
		flex-direction: column;
		border-radius: var(--r-3);
		overflow: hidden;
		box-shadow: 0 0 0 1px var(--line);
		background: var(--bg);
	}
	.clash.is-open {
		box-shadow: 0 0 0 1px var(--danger);
	}
	.clash-head {
		height: auto;
		min-height: 30px;
		flex-wrap: wrap;
	}
	.sides {
		display: grid;
		gap: 1px;
		background: var(--line);
	}
	.sides.three {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.sides.two {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	.sides.one {
		grid-template-columns: minmax(0, 1fr);
	}
	.col {
		display: flex;
		flex-direction: column;
		min-width: 0;
		background: var(--bg);
	}
	.col.p-conflict-hunk {
		background: color-mix(in srgb, var(--c) 12%, var(--bg));
	}
	.col-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s1) var(--s3);
		font-size: var(--text-sm);
		min-width: 0;
	}
	.tag {
		font-weight: 500;
		flex: none;
	}
	.col-body {
		max-height: 260px;
		overflow: auto;
	}
	.empty {
		margin: 0;
		padding: var(--s1) var(--s3);
		font-size: var(--text-sm);
	}
	.take {
		padding: 0;
	}
	.take.stacked {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s2);
		padding: var(--s3);
	}
	.take.stacked > button {
		height: var(--row-lg, 36px);
		box-shadow: 0 0 0 1px var(--line);
		font-size: var(--text-md);
	}
	.take > button.is-on {
		background: var(--select-soft);
	}
	.edit {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s3);
		box-shadow: inset 0 1px 0 var(--line);
		font-size: var(--text-sm);
	}
	.edit .p-input {
		height: auto;
		padding: var(--s2);
	}
	.edit textarea {
		width: 100%;
		min-height: 96px;
		resize: vertical;
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.context {
		border-radius: var(--r-3);
		box-shadow: 0 0 0 1px var(--line);
		overflow: hidden;
		opacity: 0.85;
	}
	.context-head {
		padding: var(--s1) var(--s3);
		font-size: var(--text-sm);
		background: var(--panel);
	}
	.none {
		margin: 0;
	}
</style>
