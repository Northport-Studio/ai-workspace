<script lang="ts">
	/*
	 * A draft to review, as the prototype's "Change to review": what it does and who asked, new access on a line of its
	 * own, each changed file as red and green lines, and Reject / Refine… / Edit by hand / Approve. Refine opens a box
	 * for the note sent back.
	 */
	import type { ModDraftDto } from "@yard/shared/contract";
	import { Button, Icon, Status, TextArea } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import { diffRows, when } from "./mod-page.ts";

	interface Props {
		draft: ModDraftDto;
		canEdit: boolean;
		busy: string | null;
		/** This draft's Refine box is open, with its note. */
		refining: boolean;
		note: string;
		editHref: string;
		onnote: (note: string) => void;
		onrefine: (open: boolean) => void;
		ondecide: (decision: "approve" | "reject" | "refine", feedback?: string) => void;
	}
	let { draft, canEdit, busy, refining, note, editHref, onnote, onrefine, ondecide }: Props = $props();
	const files = $derived(draft.changes.map((c) => ({ ...c, diff: diffRows(c) })));
</script>

<article class="flex flex-col gap-3" data-draft={draft.id}>
	<div class="flex flex-col gap-1">
		<div class="flex flex-wrap items-center gap-2">
			<span class="font-semibold">{draft.summary}</span>
			{#if draft.status === "refining"}<Status tone="info" label="Sent back" />{/if}
		</div>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">by {draft.byName ?? draft.by ?? "someone"} · {when(draft.createdAt)} · not applied</span>
	</div>
	{#if draft.feedback}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Note sent back: {draft.feedback}</p>{/if}
	{#if draft.newNeeds.length}<p class="m-0 flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-warn-text" data-draft-needs><Icon name="shield" size={16} />Asks for new access: {draft.newNeeds.join(", ")}</p>{/if}
	{#each draft.problems as p (p.path + p.message)}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text"><code>{p.path}</code>: {p.message}</p>{/each}
	{#each files as f (f.path)}
		<div class="flex flex-col gap-1" data-draft-file={f.path}>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)"><code class="text-fg">{f.path}</code> · {f.after === null ? "removed" : f.before === null ? "new" : "changed"} · {plural(f.diff.removed, "line")} removed, {f.diff.added} added</span>
			<div class="max-h-80 overflow-auto rounded-(--r-2) bg-bg-subtle py-2 font-mono text-(length:--text-sm)/(--lh)" role="table" aria-label={`Changes to ${f.path}`}>
				{#each f.diff.rows as row, i (i)}
					{#if row.op === "skip"}
						<div class="px-3 text-(--text-2)" role="row">⋯</div>
					{:else}
						<div role="row" data-diff={row.op} class={["flex gap-3 whitespace-pre px-3", row.op === "add" ? "bg-ok-bg text-ok-text" : row.op === "del" ? "bg-danger-bg text-danger-text line-through" : "text-(--text-2)"]}>
							<span class="w-8 flex-none select-none text-right opacity-60">{row.line}</span>
							<span class="w-3 flex-none select-none">{row.op === "add" ? "+" : row.op === "del" ? "−" : " "}</span>
							<span>{row.text || " "}</span>
						</div>
					{/if}
				{/each}
			</div>
		</div>
	{/each}
	{#if canEdit}
		{#if refining}
			<TextArea value={note} label="What should change?" rows={3} oninput={onnote} />
			<div class="flex flex-wrap gap-2">
				<Button size="sm" disabled={!note.trim()} loading={busy === `${draft.id}:refine`} onclick={() => ondecide("refine", note.trim())}>Send back</Button>
				<Button size="sm" variant="ghost" onclick={() => onrefine(false)}>Cancel</Button>
			</div>
		{:else}
			<div class="flex flex-wrap gap-2">
				<Button size="sm" variant="ghost" loading={busy === `${draft.id}:reject`} onclick={() => ondecide("reject")}>Reject</Button>
				<Button size="sm" variant="secondary" onclick={() => onrefine(true)}>Refine…</Button>
				<Button size="sm" variant="secondary" href={editHref} data-draft-edit>Edit by hand</Button>
				<Button size="sm" variant="primary" disabled={draft.problems.length > 0} loading={busy === `${draft.id}:approve`} onclick={() => ondecide("approve")}>Approve</Button>
			</div>
		{/if}
	{/if}
</article>
