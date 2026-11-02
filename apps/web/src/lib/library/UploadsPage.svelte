<script lang="ts">
	/*
	 * A library's Uploads: everything uploaded, pasted or dropped, newest first, by day, with where each came from and
	 * where it is used. Rows are moved from here (Move to…); nothing is filed for anyone. The chats stay on the right.
	 */
	import { DEFAULT_FILING_RULES } from "@yard/shared/canvas";
	import { Button, ConfirmDialog, FilingRulesDialog, Icon, IconButton, Menu, MenuItem, moveRows, Picker, PickerNameForm, PageHeader, SelectionBar, TextField, UploadsTable } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { LibraryParts } from "./screen.svelte.ts";
	import LibraryPageFrame from "./LibraryPageFrame.svelte";
	import { UPLOAD_KINDS, type UploadsState } from "./uploads.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		parts: LibraryParts;
		uploads: UploadsState;
	}

	let { session, parts, uploads }: Props = $props();

	const library = $derived(parts.library);
	let picker = $state<HTMLInputElement>();
	let kinds = $state<HTMLElement | null>(null);
	let more = $state<HTMLElement | null>(null);
	let rules = $state(false);
	const KIND_LABEL: Record<(typeof UPLOAD_KINDS)[number], string> = { all: "All kinds", images: "Images", files: "Files", notes: "Notes", links: "Links" };
	const phone = $derived(viewport.phone);
	const selectedCount = $derived(uploads.selection.count);
	const moving = $derived(uploads.moving);
	const options = $derived(uploads.moveOptions);
	const doomed = $derived(uploads.deleteSummary);

	$effect(() => library.markUploadsSeen());
</script>

<LibraryPageFrame {session} {library} chats={parts.chats} label="Uploads" showSaved={false} barData={{ "data-doc-bar": "" }} data={{ "data-uploads-page": "" }} {crumbs} {actions}>
	{#snippet children()}
		<div class="min-h-0 flex-1 overflow-y-auto">
			<div class="mx-auto flex max-w-[860px] flex-col gap-3 px-6 pb-16 pt-6 max-sm:px-3">
				<PageHeader bold small icon="download" title="Uploads" description="Everything you upload, paste or drop lands here first, newest on top. Move things where they belong; nothing is filed for you." />
				<div class="flex flex-wrap items-center gap-2" data-uploads-filters>
					<TextField type="search" size="sm" class="min-w-[200px] flex-1 sm:max-w-[240px]" value={uploads.query} placeholder="Find in Uploads" ariaLabel="Find in Uploads" oninput={(value) => (uploads.query = value)} />
					<button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" data-uploads-kind onclick={(event) => (kinds = event.currentTarget as HTMLElement)}>{KIND_LABEL[uploads.kind]}<Icon name="chevron-down" size={12} /></button>
					<button type="button" class={["inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-small", uploads.notMoved ? "border-accent-text bg-accent-subtle text-accent-text" : "border-line-strong bg-surface text-fg"]} aria-pressed={uploads.notMoved} data-uploads-not-moved onclick={() => (uploads.notMoved = !uploads.notMoved)}>Not moved yet{#if uploads.notMoved}<Icon name="check" size={12} />{/if}</button>
					<span class="flex-1"></span>
					{#if selectedCount}
						<SelectionBar
							variant="strip"
							label="Selected uploads"
							count={selectedCount}
							countData={{ "data-uploads-selected": "" }}
							actions={[
								{ id: "move", label: "Move to…", icon: "folder", data: { "data-uploads-move": "" } },
								...(library.readOnly ? [] : [{ id: "delete", label: "Delete", icon: "trash" as const, data: { "data-uploads-delete": "" } }]),
							]}
							onaction={(id, anchor) => (id === "move" ? uploads.openMove(uploads.selection.ids, anchor) : uploads.askDelete(uploads.selection.ids))}
						/>
					{/if}
				</div>
				<UploadsTable days={uploads.days} selected={uploads.selection.set} ontoggle={(id) => uploads.toggle(id)} onmove={library.readOnly ? undefined : (id, anchor) => uploads.openMove([id], anchor)} ondelete={library.readOnly ? undefined : (id) => uploads.askDelete([id])} onopen={(id) => library.openFile(id)} compact={phone} empty={uploads.query || uploads.kind !== "all" || uploads.notMoved ? "Nothing here matches." : "Nothing uploaded yet. Drop files on the side, or attach them in a composer."} />
			</div>
		</div>
	{/snippet}
</LibraryPageFrame>

{#snippet crumbs()}
	<Icon name="file-text" size={14} class="flex-none" /><span class="truncate">{library.host.homeName()}</span><span aria-hidden="true">/</span><span class="font-medium text-fg">Uploads</span>
{/snippet}

{#snippet actions()}
	{#if !library.readOnly}<Button variant="secondary" size="sm" onclick={() => picker?.click()}><Icon name="upload" size={14} />Upload</Button>{/if}
	<IconButton label="More" onclick={(event) => (more = event.currentTarget as HTMLElement)}><Icon name="dots" size={16} /></IconButton>
{/snippet}

<input bind:this={picker} type="file" multiple hidden onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	library.addFiles([...(input.files ?? [])], "upload");
	input.value = "";
}} />

{#if kinds}
	<Menu anchor={kinds} placement="bottom-start" width={180} label="Kinds" onclose={() => (kinds = null)}>
		{#each UPLOAD_KINDS as kind (kind)}<MenuItem onselect={() => ((uploads.kind = kind), (kinds = null))}>{KIND_LABEL[kind]}</MenuItem>{/each}
	</Menu>
{/if}
{#if more}
	<Menu anchor={more} placement="bottom-end" width={200} label="Uploads" onclose={() => (more = null)}>
		<MenuItem onselect={() => ((more = null), (rules = true))}>Filing rules</MenuItem>
	</Menu>
{/if}
{#if rules}
	<FilingRulesDialog rules={library.filingRules} defaults={DEFAULT_FILING_RULES} place={library.host.homeName()} readOnly={library.readOnly} onsave={(text) => (library.setFilingRules(text), (rules = false))} onclose={() => (rules = false)} />
{/if}
{#if moving}
	<Picker
		anchor={moving.anchor}
		placement="bottom-end"
		width={300}
		maxHeight={460}
		search
		focusSearch
		label={`Move ${moving.ids.length === 1 ? "1 file" : `${moving.ids.length} files`} to`}
		items={[...moveRows("Suggested", options.suggested), ...moveRows("Folders", options.folders), ...moveRows("Docs", options.docs)]}
		query={uploads.moveQuery}
		onquery={(value) => (uploads.moveQuery = value)}
		placeholder="Find a folder or a doc"
		actions={uploads.naming ? [] : [{ value: "new", label: "New folder…", icon: "plus", data: { "data-new-folder": "" } }]}
		onaction={() => (uploads.naming = true)}
		onchange={(id) => uploads.move(id)}
		onclose={() => (uploads.moving = null)}
		data={{ "data-move-to": "" }}
	>
		{#snippet header()}<p class="m-0 px-3 pb-1 pt-2 text-small font-semibold text-fg">{`Move ${moving.ids.length === 1 ? "1 file" : `${moving.ids.length} files`} to`}</p>{/snippet}
		{#snippet footer()}
			{#if uploads.naming}
				<PickerNameForm label="New folder" value={uploads.newFolder} placeholder="research/interviews" submit="Move" oninput={(value) => (uploads.newFolder = value)} onsubmit={() => uploads.makeFolder()} oncancel={() => (uploads.naming = false)} />
			{/if}
			<p class="m-0 flex items-start gap-1.5 border-t border-line px-3 py-2 text-small text-fg-muted"><Icon name="info" size={12} class="mt-0.5 flex-none" />Moving keeps every doc and chat that uses them working</p>
		{/snippet}
	</Picker>
{/if}
{#if doomed}
	<ConfirmDialog
		title={`Delete ${uploads.deleting?.length === 1 ? `"${doomed.title}"` : doomed.title}?`}
		body={`${doomed.used.length ? `${uploads.deleting?.length === 1 ? "It is" : "They are"} used in: ${doomed.used.join(", ")}. Those places lose ${uploads.deleting?.length === 1 ? "it" : "them"}. ` : ""}Undo brings ${uploads.deleting?.length === 1 ? "it" : "them"} back, and the workspace history keeps every saved version.`}
		confirmLabel="Delete"
		tone="danger"
		onconfirm={() => uploads.confirmDelete()}
		oncancel={() => (uploads.deleting = null)}
	/>
{/if}
