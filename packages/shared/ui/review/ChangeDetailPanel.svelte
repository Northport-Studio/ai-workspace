<script lang="ts">
	import type { ReviewChange } from "../../src/contract/review.ts";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import ReviewKind from "./ReviewKind.svelte";
	import ReviewMeaning from "./ReviewMeaning.svelte";
	import StructureDiff, { type StructureMode } from "./StructureDiff.svelte";
	import { changeName } from "./review-ui.ts";

	interface Props {
		change: ReviewChange;
		/** The agent's sentence, when there is one. */
		sentence?: string;
		read: boolean;
		mode: StructureMode;
		onmode: (mode: StructureMode) => void;
		/** A file read by meaning shows that first; this switches to its lines. */
		view?: "meaning" | "lines";
		onview?: (view: "meaning" | "lines") => void;
		onread?: (read: boolean) => void;
		onask?: () => void;
		onplain?: () => void;
		onclose?: () => void;
		/** Opened in place in a list rather than beside a table: no heading or close button. */
		inline?: boolean;
	}

	let { change, sentence, read, mode, onmode, view = "meaning", onview, onread, onask, onplain, onclose, inline = false }: Props = $props();

	const meaningFirst = $derived(!!change.meaning && view === "meaning");
</script>

<section class={inline ? "flex min-w-0 flex-col gap-3" : "flex min-w-0 flex-col gap-3 rounded-panel border border-line bg-surface p-4"} aria-label={changeName(change)} data-change-detail={change.id}>
	{#if !inline}
		<div class="flex items-start gap-2">
			<h3 class="m-0 min-w-0 flex-1 font-mono text-body font-semibold [overflow-wrap:anywhere]">{changeName(change)}</h3>
			{#if onclose}<IconButton label="Close" variant="bare" onclick={() => onclose()}><Icon name="close" size={16} /></IconButton>{/if}
		</div>
		<div class="flex flex-wrap items-center gap-2"><ReviewKind label={change.kind} /><span class="text-small text-fg-muted">{change.readAs}</span></div>
		<p class="m-0 font-mono text-small text-fg-muted [overflow-wrap:anywhere]">{change.paths.join(", ")}</p>
		<p class="m-0 text-body text-fg">{sentence ?? change.summary}</p>
	{/if}
	{#if change.meaning && onview}
		<Segmented label="Read it" value={view} onchange={(v) => onview(v as "meaning" | "lines")} items={[{ value: "meaning", label: "By meaning" }, { value: "lines", label: "Lines" }]} />
	{/if}
	{#if meaningFirst && change.meaning}
		<ReviewMeaning meaning={change.meaning} proof={change.proof} />
	{:else}
		<StructureDiff hunks={change.hunks} {mode} {onmode} {onplain} />
		{#if change.proof && !change.meaning}
			<p class="m-0 flex flex-wrap items-center gap-2 text-small text-fg-muted" data-review-proof={change.proof.holds ? "holds" : "fails"}><ReviewKind label={change.proof.holds ? "Proof holds" : "Proof fails, not folded"} tone={change.proof.holds ? "ok" : "danger"} /><strong class="font-medium text-fg">{change.proof.rule}.</strong> {change.proof.detail}</p>
		{/if}
	{/if}
	{#if change.reach}
		<div class="flex flex-col gap-1 border-t border-line pt-3" data-change-reach>
			<h4 class="m-0 text-body font-semibold text-fg">Who calls it</h4>
			<dl class="m-0 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-1 text-small">
				<dt class="text-fg-muted">Direct</dt><dd class="m-0 text-fg">{change.reach.callers} outside tests{change.reach.testCallers ? `, ${change.reach.testCallers} in tests` : ""}</dd>
				{#if change.reach.through}<dt class="text-fg-muted">Through</dt><dd class="m-0 text-fg">{change.reach.through}</dd>{/if}
				<dt class="text-fg-muted">Measured</dt><dd class="m-0 text-fg">{change.reach.note}</dd>
			</dl>
		</div>
	{/if}
	<div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
		{#if onread && change.group !== "folded"}<Button size="sm" variant="secondary" onclick={() => onread(!read)}><Icon name={read ? "check-circle" : "check"} size={14} />{read ? "Read, undo" : "Mark read"}</Button>{/if}
		{#if onask}<Button size="sm" variant="ghost" onclick={() => onask()}><Icon name="chat" size={14} />Ask about this</Button>{/if}
		{#if onplain}<Button size="sm" variant="ghost" onclick={() => onplain()}><Icon name="code" size={14} />Plain diff</Button>{/if}
	</div>
</section>
