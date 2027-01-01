<script lang="ts">
	/*
	 * The drafts of a mod waiting for review, in the mod editor's right column: each with who sent it, its files, the
	 * access it asks for and its problems; Approve, Refine with a note, Reject. Nothing is live before it is approved.
	 */
	import { plural } from "@yard/shared";
	import { Badge, Button, Status, TextArea } from "@yard/shared/ui";
	import type { ModEditorState } from "../mod-editor.svelte.ts";

	interface Props {
		editor: ModEditorState;
		canEdit: boolean;
	}

	let { editor, canEdit }: Props = $props();
	const mod = $derived(editor.mod);
	let refining = $state<string | null>(null); // ui-state: the draft whose note is being written
	let note = $state(""); // ui-state: the note's draft

	const by = (name: string | null) => name ?? "someone";

	async function refine(id: string): Promise<void> {
		const draft = editor.waiting.find((d) => d.id === id);
		if (draft && (await editor.decide(draft, "refine", note.trim() || undefined))) {
			refining = null;
			note = "";
		}
	}
</script>

{#if mod && editor.waiting.length}
	<section class="review" aria-label="To review" data-mod-editor-review>
		<h2 class="p-strong">To review <span class="p-c3">{editor.waiting.length}</span></h2>
		{#each editor.waiting as draft, i (draft.id)}
			<article class="p-card draft p-sm" data-mod-editor-draft={draft.id}>
				<div class="draft-head">
					<span class="p-grow p-strong">{draft.summary}</span>
					{#if draft.status === "refining"}<Status tone="info" label="Sent back" />{/if}
					{#if i === 0}<Badge tone="accent">Shown</Badge>{/if}
				</div>
				<span class="p-c2">{by(draft.byName)} · {plural(draft.changes.length, "file")}: {draft.changes.map((c) => c.path).join(", ")}</span>
				{#if draft.newNeeds.length}<Status tone="warn" label={`Asks for: ${draft.newNeeds.join(", ")}`} />{/if}
				{#if draft.problems.length}
					<ul class="problems" data-mod-editor-problems>{#each draft.problems as p (p.path + p.message)}<li><code>{p.path}</code>: {p.message}</li>{/each}</ul>
				{/if}
				{#if draft.feedback}<p class="p-c2">Your note: {draft.feedback}</p>{/if}
				{#if refining === draft.id}
					<TextArea ariaLabel="What to change" placeholder="What should change? The agent sees this." rows={3} value={note} autofocus oninput={(v) => (note = v)} />
					<div class="acts">
						<Button variant="primary" size="sm" loading={editor.busy === `${draft.id}:refine`} onclick={() => void refine(draft.id)}>Send back</Button>
						<Button variant="ghost" size="sm" onclick={() => (refining = null)}>Cancel</Button>
					</div>
				{:else if canEdit && mod.canAdmin}
					<div class="acts">
						<Button variant="primary" size="sm" disabled={draft.problems.length > 0 || editor.dirty} title={draft.problems.length ? "Fix its problems first" : editor.dirty ? "Save or discard your edits first" : undefined} loading={editor.busy === `${draft.id}:approve`} onclick={() => void editor.decide(draft, "approve")}>Approve</Button>
						<Button variant="secondary" size="sm" onclick={() => ((refining = draft.id), (note = ""))}>Refine</Button>
						<Button variant="ghost" size="sm" loading={editor.busy === `${draft.id}:reject`} onclick={() => void editor.decide(draft, "reject")}>Reject</Button>
					</div>
				{:else}
					<p class="p-c2">{mod.home === "org" ? "An org admin approves changes to org mods." : "Someone who can edit the project approves it."}</p>
				{/if}
			</article>
		{/each}
	</section>
{/if}

<style>
	.review {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	h2 {
		margin: 0;
		font-size: var(--text-md);
	}
	h2 .p-c3 {
		font-weight: 400;
	}
	.draft {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
	}
	.draft p {
		margin: 0;
	}
	.draft-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.problems {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0;
		padding-left: 16px;
		color: var(--danger-text);
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
