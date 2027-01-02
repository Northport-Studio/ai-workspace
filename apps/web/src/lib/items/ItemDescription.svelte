<script lang="ts">
	/*
	 * An item's Description (wave 21) at the top of its conversation: one line with its first words until it is opened,
	 * then the Markdown as Chat draws it (pictures, references as chips); Edit opens the Docs editor on a copy, Save
	 * keeps it as the next version. An item without one has only a quiet "Add description". Stateless: `ItemDescriptionState` (description.svelte.ts) holds it.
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
		/** Shown in full, with no line to fold it into (the Details tab). */
		open?: boolean;
		fileHref?: (path: string) => string | null;
		/** Where a code span or a link in the text leads, when it names a file that exists; default: as `fileHref`. */
		textHref?: (text: string) => string | null;
		/** Where a picture's path loads from. */
		fileSrc?: (path: string) => string | null;
		/** The person editing, for the editor's caret. */
		user?: { name: string; color: string };
		/** Where `#` references lead: runs, files, docs and examples read as chips. */
		place?: ObjectChipPlace | null;
	}

	let { description: d, open = false, fileHref, textHref, fileSrc, place = null, user = { name: "You", color: "var(--accent)" } }: Props = $props();

	let root = $state<HTMLElement | null>(null); // ui-state: the block, brought into view when its editor opens
	$effect(() => {
		if (d.editing) root?.scrollIntoView({ block: "nearest" });
	});

	const folded = $derived(!open && d.folded);
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	const files = (p: string) => fileHref?.(p) ?? null;
	const html = $derived(
		d.text
			? renderMarkdown(d.text, {
					fileHref: textHref ?? fileHref,
					workspaceUrl: fileSrc,
					referenceChip: (ref) => referenceChipOf(ref, { fileHref: files, place: place ?? undefined }),
					objectChip: (ref) => (place ? objectReferenceChip(ref, { ...place, fileHref: files }) : null),
				})
			: "",
	);
	const meta = $derived(d.description && d.description.version > 0 ? `v${d.description.version}${d.description.updatedBy ? ` · ${d.description.updatedBy.name}` : ""} · ${shortAgo(d.description.updatedAt)}` : null);
</script>

<section class="desc" class:editing={d.editing} aria-label="Description" bind:this={root} data-item-description={d.editing ? "editing" : d.text ? "read" : "empty"}>
	{#if d.editing || d.text}
		<div class="head">
			{#if d.editing}
				<b>Description</b>
				<span class="grow"></span>
				<Button size="sm" variant="ghost" onclick={d.cancel} disabled={d.saving} data-item-description-cancel>Cancel</Button>
				<Button size="sm" variant="primary" loading={d.saving} onclick={() => void d.save()} data-item-description-save>{d.conflict ? "Save again" : "Save"}</Button>
			{:else if open}
				<b class="title">Description</b>
				{#if meta}<span class="p-c3 lead">{meta}</span>{/if}
				<span class="grow"></span>
				{#if d.canEdit}<Button size="sm" variant="ghost" icon="pencil" onclick={d.edit} data-item-description-edit>Edit</Button>{/if}
			{:else}
				<button type="button" class="open" aria-expanded={!d.folded} onclick={d.toggle} data-item-description-more>
					<Icon name={d.folded ? "chevron-right" : "chevron-down"} size={14} /><b>Description</b>
					{#if d.folded}<span class="lead p-c3">{d.lead}</span>{:else if meta}<span class="p-c3 lead" data-item-description-meta>{meta}</span>{/if}
				</button>
				{#if d.canEdit && !d.folded}<Button size="sm" variant="ghost" icon="pencil" onclick={d.edit} data-item-description-edit>Edit</Button>{/if}
			{/if}
		</div>
	{/if}
	{#if d.error}<Alert tone={d.conflict ? "warning" : "danger"} title={d.conflict ? "A newer version was saved" : "Not saved"}>{d.error}</Alert>{/if}
	{#if d.editing && d.fragment}
		<div class="editor" data-item-description-editor>
			{#if LoadedEditor}
				<LoadedEditor fragment={d.fragment} provider={null} {user} editable autofocus plus={false} label="Description" placeholder="What this item is about, what done looks like, links. Type / for a block." />
			{/if}
		</div>
	{:else if d.text}
		{#if !folded}<div class="body md p-prose" class:full={open} data-item-description-body>{@html html}</div>{/if}
	{:else if d.canEdit}
		<button type="button" class="empty p-c3" onclick={d.edit} data-item-description-add><Icon name="plus" size={13} />Add description</button>
	{/if}
</section>

<style>
	.desc {
		display: flex;
		flex-direction: column;
		flex: none;
		gap: var(--s1);
		min-width: 0;
	}
	.open {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
		min-height: 24px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-2);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.open b {
		font-weight: 500;
	}
	.open:hover {
		color: var(--text);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
		font-size: var(--text-sm);
	}
	.lead {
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
	.body.full {
		max-height: none;
	}
	.title {
		font-size: var(--text-md);
		font-weight: 500;
	}
	.body :global(img) {
		max-width: 100%;
		height: auto;
	}
	.body :global(pre) {
		max-width: 100%;
		overflow-x: auto;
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
</style>
