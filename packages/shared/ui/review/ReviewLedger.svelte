<script lang="ts">
	import type { ReviewChange, ReviewGroup } from "../../src/contract/review.ts";
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import ReviewKind from "./ReviewKind.svelte";
	import { changeName, GROUP_LABEL, GROUP_NOTE, reachText } from "./review-ui.ts";

	interface Props {
		changes: ReviewChange[];
		sentences?: Record<string, string>;
		reads: Record<string, string>;
		/** The row whose detail is open beside the table. */
		selected: string | null;
		onselect: (id: string) => void;
		onread: (id: string, read: boolean) => void;
		/** Setup's "Before you deploy" button. */
		onsetup?: () => void;
		/** The detail panel is open beside it: fewer columns fit. */
		narrow?: boolean;
	}

	let { changes, sentences = {}, reads, selected, onselect, onread, onsetup, narrow = false }: Props = $props();

	const ORDER: ReviewGroup[] = ["readFirst", "moved", "sameEdit", "newCode", "setup", "tests", "folded"];
	const groups = $derived(ORDER.map((g) => ({ g, rows: changes.filter((c) => c.group === g) })).filter((x) => x.rows.length));
	/** Columns: check, change, kind, what it does now, reach, lines, read as. The narrow form keeps check, change, kind, lines. */
	const COLS = $derived(narrow ? "@min-[900px]:grid-cols-[36px_minmax(0,1.4fr)_minmax(0,1fr)_88px]" : "@min-[900px]:grid-cols-[36px_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1.4fr)_minmax(0,1fr)_88px_minmax(0,0.8fr)]");
	const wide = (cls: string) => (narrow ? "hidden" : cls);
</script>

<!-- Every change as a row, grouped by what it needs. Below 900px wide each row stacks: nothing scrolls sideways. -->
<div class="@container flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" data-review-ledger>
	<div class={cx("hidden min-h-10 items-center gap-3 border-b border-line px-3 text-small font-medium text-fg-muted @min-[900px]:grid", COLS)} aria-hidden="true">
		<span></span><span>Change</span><span>Kind</span><span class={wide("")}>What it does now</span><span class={wide("")}>Reach</span><span class="text-right">Lines</span><span class={wide("")}>Read as</span>
	</div>
	{#each groups as { g, rows } (g)}
		{@const read = rows.filter((r) => reads[r.id]).length}
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-bg-subtle px-3 py-2 text-small" data-ledger-group={g}>
			<span class="font-semibold text-fg">{GROUP_LABEL[g]}</span>
			<span class="text-fg-muted">{GROUP_NOTE[g]}</span>
			<span class="ml-auto flex items-center gap-2 text-fg-muted">
				{#if g === "folded"}{rows.every((r) => r.proof?.holds) ? "All proofs hold" : "A proof fails"}{:else}{read} of {rows.length} read{/if}
				{#if g === "setup" && onsetup}<Button size="sm" variant="secondary" onclick={() => onsetup()}>Before you deploy</Button>{/if}
			</span>
		</div>
		{#each rows as c (c.id)}
			{@const reach = reachText(c.reach)}
			<div class={cx("grid grid-cols-[36px_minmax(0,1fr)] items-start gap-x-3 gap-y-1 border-b border-line px-3 py-2 last:border-b-0", COLS, selected === c.id ? "bg-accent-subtle" : "hover:bg-surface-hover")} data-ledger-row={c.id} data-selected={selected === c.id ? "" : undefined}>
				<span class="row-span-5 @min-[900px]:row-span-1">
					{#if c.group === "folded"}
						<span class="grid h-6 w-6 place-items-center text-fg-muted"><Icon name="layers" size={16} label="Folded with proof" /></span>
					{:else}
						<Checkbox checked={!!reads[c.id]} label={`Read ${changeName(c)}`} onchange={(v) => onread(c.id, v)} />
					{/if}
				</span>
				<button type="button" class="flex min-w-0 flex-col border-none bg-transparent p-0 text-left text-fg" aria-pressed={selected === c.id} onclick={() => onselect(c.id)}>
					<span class="truncate font-mono text-small font-semibold">{changeName(c)}</span>
					<span class="truncate font-mono text-small text-fg-muted" title={c.paths.join("\n")}>{c.paths[0]}</span>
				</button>
				<span class="min-w-0"><ReviewKind label={c.kind} /></span>
				<span class={wide("min-w-0 text-small text-fg")}>{sentences[c.id] ?? c.summary}</span>
				<span class={wide("min-w-0 text-small text-fg-muted @min-[900px]:block")} title={c.reach?.note}>{reach ?? (c.proof ? c.proof.rule : "")}</span>
				<span class="whitespace-nowrap font-mono text-small @min-[900px]:text-right"><span class="text-ok-text">+{c.additions}</span> <span class="text-danger-text">−{c.deletions}</span></span>
				<span class={wide("hidden min-w-0 truncate text-small text-fg-muted @min-[900px]:block")}>{c.readAs}</span>
			</div>
		{/each}
	{/each}
</div>
