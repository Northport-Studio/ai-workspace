<script lang="ts">
	/*
	 * A board's Uploads: everything uploaded, pasted or dropped, newest first, by day, with where each came from and
	 * where it is used. Rows are moved from here (Move to…); nothing is filed for anyone. The chats stay on the right.
	 */
	import { DEFAULT_FILING_RULES } from "@yard/shared/canvas";
	import { Button, ConfirmDialog, FilingRulesDialog, Icon, IconButton, Menu, MenuItem, MoveToPopover, UploadsTable } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { BoardParts } from "./screen.svelte.ts";
	import BoardFilesPanel from "./BoardFilesPanel.svelte";
	import DocChats from "./DocChats.svelte";
	import FileMainPane from "./FileMainPane.svelte";
	import { UPLOAD_KINDS, type UploadsState } from "./uploads.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		parts: BoardParts;
		uploads: UploadsState;
	}

	let { session, parts, uploads }: Props = $props();

	const board = $derived(parts.board);
	let picker = $state<HTMLInputElement>();
	let kinds = $state<HTMLElement | null>(null);
	let more = $state<HTMLElement | null>(null);
	let rules = $state(false);
	const KIND_LABEL: Record<(typeof UPLOAD_KINDS)[number], string> = { all: "All kinds", images: "Images", files: "Files", notes: "Notes", links: "Links" };
	const phone = $derived(viewport.phone);
	const selectedCount = $derived(uploads.selected.size);
	const moving = $derived(uploads.moving);
	const options = $derived(uploads.moveOptions);
	const doomed = $derived(uploads.deleteSummary);

	$effect(() => board.markUploadsSeen());
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" data-uploads-page>
	<section class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" aria-label="Uploads">
		{#if board.shown}
			<FileMainPane {board} fileUrl={(path) => session.fileUrl(path)} me={session.user.id} back="Uploads" oninsert={(id) => parts.page.insert(id)} />
		{/if}
		<div class="flex h-12 flex-none items-center gap-2 border-b border-line px-4" data-doc-bar>
			<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted"><Icon name="board" size={14} class="flex-none" /><span class="truncate">{board.host.boardName()}</span><span aria-hidden="true">/</span><span class="font-medium text-fg">Uploads</span></nav>
			<span class="flex-1"></span>
			{#if !board.readOnly}<Button variant="secondary" size="sm" onclick={() => picker?.click()}><Icon name="upload" size={14} />Upload</Button>{/if}
			<IconButton label="More" onclick={(event) => (more = event.currentTarget as HTMLElement)}><Icon name="dots" size={16} /></IconButton>
		</div>
		<div class="min-h-0 flex-1 overflow-y-auto">
			<div class="mx-auto flex max-w-[860px] flex-col gap-3 px-6 pb-16 pt-6 max-sm:px-3">
				<header class="flex items-start gap-3">
					<span class="grid size-9 flex-none place-items-center rounded-control border border-line bg-surface text-fg-muted"><Icon name="download" size={16} /></span>
					<div class="flex min-w-0 flex-col gap-1">
						<h1 class="m-0 text-h3 font-bold">Uploads</h1>
						<p class="m-0 text-body text-fg-muted">Everything you upload, paste or drop lands here first, newest on top. Move things where they belong; nothing is filed for you.</p>
					</div>
				</header>
				<div class="flex flex-wrap items-center gap-2" data-uploads-filters>
					<label class="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 sm:max-w-[240px]">
						<Icon name="search" size={14} class="text-fg-muted" />
						<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none" placeholder="Find in Uploads" aria-label="Find in Uploads" value={uploads.query} oninput={(event) => (uploads.query = (event.currentTarget as HTMLInputElement).value)} />
					</label>
					<button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" data-uploads-kind onclick={(event) => (kinds = event.currentTarget as HTMLElement)}>{KIND_LABEL[uploads.kind]}<Icon name="chevron-down" size={12} /></button>
					<button type="button" class={["inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-small", uploads.notMoved ? "border-accent-text bg-accent-subtle text-accent-text" : "border-line-strong bg-surface text-fg"]} aria-pressed={uploads.notMoved} data-uploads-not-moved onclick={() => (uploads.notMoved = !uploads.notMoved)}>Not moved yet{#if uploads.notMoved}<Icon name="check" size={12} />{/if}</button>
					<span class="flex-1"></span>
					{#if selectedCount}
						<span class="text-small font-medium text-accent-text" data-uploads-selected>{selectedCount} selected</span>
						<button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" data-uploads-move onclick={(event) => uploads.openMove([...uploads.selected], event.currentTarget as HTMLElement)}><Icon name="folder" size={14} />Move to…</button>
						{#if !board.readOnly}<button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover hover:text-danger-text" data-uploads-delete onclick={() => uploads.askDelete([...uploads.selected])}><Icon name="trash" size={14} />Delete</button>{/if}
					{/if}
				</div>
				<UploadsTable days={uploads.days} selected={uploads.selected} ontoggle={(id) => uploads.toggle(id)} onmove={board.readOnly ? undefined : (id, anchor) => uploads.openMove([id], anchor)} ondelete={board.readOnly ? undefined : (id) => uploads.askDelete([id])} onopen={(id) => board.openFile(id)} compact={phone} empty={uploads.query || uploads.kind !== "all" || uploads.notMoved ? "Nothing here matches." : "Nothing uploaded yet. Drop files on the side, or attach them in the composer."} />
			</div>
		</div>
	</section>
	{#if !phone}
		<!-- The board's files stay open beside Uploads, with Uploads current. -->
		<div class="flex min-h-0 w-[288px] flex-none max-[1100px]:hidden" data-files-panel>
			<BoardFilesPanel {session} />
		</div>
		<div class="flex min-h-0 w-[420px] flex-none" style="max-width:40vw">
			<DocChats {session} {board} chats={parts.chats} onask={(text) => ((parts.composer.text = text), void parts.composer.send())} />
		</div>
	{/if}
</div>

<input bind:this={picker} type="file" multiple hidden onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	board.addFiles([...(input.files ?? [])], "upload");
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
	<FilingRulesDialog rules={board.filingRules} defaults={DEFAULT_FILING_RULES} board={board.host.boardName()} readOnly={board.readOnly} onsave={(text) => (board.setFilingRules(text), (rules = false))} onclose={() => (rules = false)} />
{/if}
{#if moving}
	<MoveToPopover
		anchor={moving.anchor}
		title={`Move ${moving.ids.length === 1 ? "1 file" : `${moving.ids.length} files`} to`}
		query={uploads.moveQuery}
		onquery={(value) => (uploads.moveQuery = value)}
		suggested={options.suggested}
		folders={options.folders}
		docs={options.docs}
		onpick={(id) => uploads.move(id)}
		naming={uploads.naming}
		folderName={uploads.newFolder}
		onnaming={(on) => (uploads.naming = on)}
		onfoldername={(value) => (uploads.newFolder = value)}
		onmakefolder={() => uploads.makeFolder()}
		onclose={() => (uploads.moving = null)}
	/>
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
