<script lang="ts">
	/*
	 * An item's Description (wave 21) at the top of its page: the Markdown read as Chat draws it (pictures, references
	 * as chips), folded to a few lines when long with Show more; Edit opens the Docs editor on a copy, Save keeps it as
	 * the next version. Stateless: `ItemDescriptionState` (description.svelte.ts) holds it.
	 */
	import { Alert, Button, Icon } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { referenceChipOf } from "#lib/chat/message-mentions.ts";
	import { objectReferenceChip, type ObjectChipPlace } from "#lib/chat/object-references.ts";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	import { shortAgo } from "./format.ts";
	import type { ItemDescriptionState } from "./description.svelte.ts";

	interface Props {
		description: ItemDescriptionState;
		fileHref?: (path: string) => string | null;
		/** Where a picture's path loads from. */
		fileSrc?: (path: string) => string | null;
		/** The person editing, for the editor's caret. */
		user?: { name: string; color: string };
		/** Where `#` references lead: runs, files, docs and examples read as chips. */
		place?: ObjectChipPlace | null;
	}

	let { description: d, fileHref, fileSrc, place = null, user = { name: "You", color: "var(--accent)" } }: Props = $props();

	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	const files = (p: string) => fileHref?.(p) ?? null;
	const html = $derived(
		d.text
			? renderMarkdown(d.text, {
					fileHref,
					workspaceUrl: fileSrc,
					referenceChip: (ref) => referenceChipOf(ref, { fileHref: files, place: place ?? undefined }),
					objectChip: (ref) => (place ? objectReferenceChip(ref, { ...place, fileHref: files }) : null),
				})
			: "",
	);
	const meta = $derived(d.description && d.description.version > 0 ? `v${d.description.version}${d.description.updatedBy ? ` · ${d.description.updatedBy.name}` : ""} · ${shortAgo(d.description.updatedAt)}` : null);
</script>

<section class="desc" class:editing={d.editing} aria-label="Description" data-item-description={d.editing ? "editing" : d.text ? "read" : "empty"}>
	<div class="head">
		<Icon name="file-text" size={14} />
		<b>Description</b>
		{#if meta && !d.editing}<span class="p-c3 meta" data-item-description-meta>{meta}</span>{/if}
		<span class="grow"></span>
		{#if d.editing}
			<Button size="sm" variant="ghost" onclick={d.cancel} disabled={d.saving} data-item-description-cancel>Cancel</Button>
			<Button size="sm" variant="primary" loading={d.saving} onclick={() => void d.save()} data-item-description-save>{d.conflict ? "Save again" : "Save"}</Button>
		{:else if d.canEdit && d.text}
			<Button size="sm" variant="ghost" icon="pencil" onclick={d.edit} data-item-description-edit>Edit</Button>
		{/if}
	</div>
	{#if d.error}<Alert tone={d.conflict ? "warning" : "danger"} title={d.conflict ? "A newer version was saved" : "Not saved"}>{d.error}</Alert>{/if}
	{#if d.editing && d.fragment}
		<div class="editor" data-item-description-editor>
			{#if LoadedEditor}
				<LoadedEditor fragment={d.fragment} provider={null} {user} editable autofocus plus={false} label="Description" placeholder="What this item is about, what done looks like, links. Type / for a block." />
			{/if}
		</div>
	{:else if d.text}
		<div class="body md p-prose" class:folded={d.folded} data-item-description-body>{@html html}</div>
		{#if d.long}
			<Button size="sm" variant="ghost" icon={d.expanded ? "chevron-up" : "chevron-down"} class="more" onclick={d.toggle} data-item-description-more>{d.expanded ? "Show less" : "Show more"}</Button>
		{/if}
	{:else if d.canEdit}
		<button type="button" class="empty p-c3" onclick={d.edit} data-item-description-add><Icon name="plus" size={13} />Add a description</button>
	{:else}
		<p class="empty p-c3">No description.</p>
	{/if}
</section>

<style>
	.desc {
		display: flex;
		flex-direction: column;
		flex: none;
		gap: var(--s1);
		min-width: 0;
		margin: var(--s2) var(--s3);
		padding: var(--s2) var(--s3);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
		font-size: var(--text-sm);
	}
	.meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.grow {
		flex: 1;
	}
	/* Opened in full it still leaves the tabs room: a long one scrolls in place. */
	.body {
		min-width: 0;
		max-height: 50vh;
		overflow: auto;
		overflow-wrap: anywhere;
	}
	.body :global(img) {
		max-width: 100%;
		height: auto;
	}
	.body :global(pre) {
		max-width: 100%;
		overflow-x: auto;
	}
	.folded {
		max-height: 9em;
		overflow: hidden;
	}
	.desc :global(.more) {
		align-self: flex-start;
	}
	.editor {
		min-height: 120px;
		max-height: 50vh;
		overflow: auto;
		padding: var(--s1) var(--s2);
		border-radius: var(--r-2);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.editor:focus-within {
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.empty {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
		align-self: flex-start;
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	p.empty {
		cursor: default;
	}
</style>
