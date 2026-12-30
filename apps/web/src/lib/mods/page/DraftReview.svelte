<script lang="ts">
	/*
	 * A draft to review, as the prototype's "Change to review": what it does and who asked, new access on a line of its
	 * own, each changed file as Pane's diff (`.p-diff-file` with red and green lines), and Reject / Refine… / Edit by
	 * hand / Approve. Refine opens a box for the note sent back.
	 */
	import type { ModDraftDto } from "@yard/shared/contract";
	import { Badge, Button, Icon, TextArea } from "@yard/shared/ui";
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

<article class="p-vstack draft" data-draft={draft.id}>
	<div class="p-vstack draft-head">
		<div class="p-hstack">
			<b class="p-ell">{draft.summary}</b>
			{#if draft.status === "refining"}<Badge tone="info">Sent back</Badge>{/if}
		</div>
		<span class="p-sm p-c2">by {draft.byName ?? draft.by ?? "someone"} · {when(draft.createdAt)} · not applied</span>
	</div>
	{#if draft.feedback}<p class="p-sm p-c2 draft-p">Note sent back: {draft.feedback}</p>{/if}
	{#if draft.newNeeds.length}<p class="p-hstack p-sm draft-p draft-needs" data-draft-needs><Icon name="shield" size="sm" class="p-i" />Asks for new access: {draft.newNeeds.join(", ")}</p>{/if}
	{#each draft.problems as p (p.path + p.message)}<p class="p-sm p-t-danger draft-p"><code>{p.path}</code>: {p.message}</p>{/each}
	<div class="p-diff">
		{#each files as f (f.path)}
			<div class="p-diff-file" data-draft-file={f.path}>
				<div class="p-diff-head">
					<span class="p-diff-path">{f.path}</span>
					<span class="p-sm p-c3">{f.after === null ? "removed" : f.before === null ? "new" : "changed"}</span>
					<span class="p-diffstat p-sm"><span class="p-t-success">+{f.diff.added}</span> <span class="p-t-danger">−{f.diff.removed}</span><span class="p-c3"> · {plural(f.diff.removed, "line")} removed</span></span>
				</div>
				<div class="draft-scroll">
					<table class="p-diff-hunk" aria-label={`Changes to ${f.path}`}>
						<colgroup><col class="ln" /><col /></colgroup>
						<tbody>
							{#each f.diff.rows as row, i (i)}
								{#if row.op === "skip"}
									<tr class="p-dl hh"><td class="ln"></td><td class="tx">⋯</td></tr>
								{:else}
									<tr class={["p-dl", row.op === "add" ? "add" : row.op === "del" ? "del" : "ctx"]} data-diff={row.op}>
										<td class="ln">{row.line}</td>
										<td class="tx">{row.text || " "}</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		{/each}
	</div>
	{#if canEdit}
		{#if refining}
			<TextArea value={note} label="What should change?" rows={3} oninput={onnote} />
			<div class="p-hstack draft-actions">
				<Button size="sm" disabled={!note.trim()} loading={busy === `${draft.id}:refine`} onclick={() => ondecide("refine", note.trim())}>Send back</Button>
				<Button size="sm" variant="ghost" onclick={() => onrefine(false)}>Cancel</Button>
			</div>
		{:else}
			<div class="p-hstack draft-actions">
				<Button size="sm" variant="ghost" loading={busy === `${draft.id}:reject`} onclick={() => ondecide("reject")}>Reject</Button>
				<Button size="sm" variant="secondary" onclick={() => onrefine(true)}>Refine…</Button>
				<Button size="sm" variant="secondary" href={editHref} data-draft-edit>Edit by hand</Button>
				<Button size="sm" variant="primary" disabled={draft.problems.length > 0} loading={busy === `${draft.id}:approve`} onclick={() => ondecide("approve")}>Approve</Button>
			</div>
		{/if}
	{/if}
</article>

<style>
	.draft {
		gap: var(--s3);
	}
	.draft-head {
		gap: var(--s0);
	}
	.draft-p {
		margin: 0;
	}
	.draft-needs {
		color: var(--warning-text);
	}
	.draft-scroll {
		max-height: 20rem;
		overflow: auto;
	}
	.draft-actions {
		flex-wrap: wrap;
	}
</style>
