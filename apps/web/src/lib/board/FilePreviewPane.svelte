<script lang="ts">
	/*
	 * A file of the board opened in the main pane (`FileMainPane`): the file itself (a PDF paged, a picture, a note's text), what it is
	 * and where it is used, and that opening it did not tick it. Insert places it in the open doc.
	 */
	import type { Block } from "@yard/shared/canvas";
	import { Button, Checkbox, FilePreview, Icon } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { formatBytes, type BoardState } from "./board.svelte.ts";

	interface Props {
		board: BoardState;
		block: Block;
		fileUrl: (path: string) => string;
		me: string;
		oninsert: () => void;
	}

	let { board, block, fileUrl, me, oninsert }: Props = $props();

	const canvas = $derived(board.canvas);
	const path = $derived(block.type === "image" || block.type === "file" ? block.file : "");
	const preview = useFilePreview(() => ({ canvas: board.canvas, file: path && !("uploading" in block && block.uploading) ? path : null, name: "title" in block ? String(block.title) : path, mime: block.type === "file" ? block.mime : undefined, eager: true }));
	const kindLabel = $derived(block.type === "file" ? ((block.title || block.file).split(".").pop() ?? "File").toUpperCase() : block.type === "image" ? "Image" : block.type === "note" ? "Note" : block.type === "link" ? "Link" : block.type === "code" ? "Code" : block.type === "prototype" ? "Prototype" : block.type === "spec" ? "Spec" : "Block");
	const by = $derived(block.byId === me ? "you" : (block.by ?? "someone"));
	const where = $derived(block.filed === false ? "Uploads" : (block.folder ?? board.groups.find((g) => g.blocks.some((b) => b.id === block.id))?.label ?? ""));
	const placedIn = $derived(board.placedIn(block.id));
	const ticked = $derived(board.picked.isBlock(block.id));
	const shownKind = $derived(preview.kind === "other" && preview.text?.status === "ready" ? "text" : preview.kind);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-file-preview={block.id}>
	<div class="min-h-0 flex-1 overflow-auto bg-bg p-3" data-file-preview-body>
		{#if block.type === "image" && block.file}
			<img src={fileUrl(block.file)} alt={block.title} class="mx-auto block max-w-full rounded-control border border-line" />
		{:else if block.type === "file"}
			{#if shownKind === "other"}
				<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted">There is no preview for this kind of file.</div>
			{:else}
				<div class="flex h-full min-h-[360px] flex-col"><FilePreview kind={shownKind} name={block.title} mode="full" src={preview.src} text={preview.text} offline={canvas.offline} onretry={() => preview.retry()} /></div>
			{/if}
		{:else if block.type === "note" || block.type === "spec"}
			<div class="rounded-panel border border-line bg-surface px-5 py-4">
				<RichEditor fragment={canvas.noteFragment(block.id)} provider={canvas.provider} user={canvas.user} editable={!board.readOnly} label={kindLabel} />
			</div>
		{:else if block.type === "link"}
			<div class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4">
				<span class="text-body font-semibold">{block.title}</span>
				{#if block.description}<span class="text-small text-fg-muted">{block.description}</span>{/if}
				<a class="text-small text-accent-text" href={block.url} target="_blank" rel="noopener noreferrer">{block.url}</a>
			</div>
		{:else if block.type === "prototype"}
			<div class="grid grid-cols-2 gap-2">
				{#each block.screens as screen (screen.id)}
					<figure class="m-0 flex flex-col gap-1"><img src={fileUrl(screen.image)} alt="" class="w-full rounded-control border border-line" /><figcaption class="text-small text-fg-muted">{screen.name}</figcaption></figure>
				{/each}
			</div>
		{:else}
			<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted">{board.titleOf(block)}</div>
		{/if}
	</div>
	<div class="flex flex-none flex-col gap-2 border-t border-line bg-surface p-3 text-small" data-file-preview-foot>
		<p class="m-0 text-fg-muted" data-file-facts>{[kindLabel, block.type === "file" ? formatBytes(block.size) : "", `${block.filed === false ? "uploaded" : "added"} by ${by}${block.createdAt ? `, ${relativeTime(block.createdAt)}` : ""}`, where].filter(Boolean).join(" · ")}</p>
		<p class="m-0 text-fg-muted" data-file-placed>{placedIn.length ? `Placed in ${placedIn.length} doc${placedIn.length === 1 ? "" : "s"}: ${placedIn.map((d) => d.title || "Untitled").join(", ")}` : "Not placed in a doc yet"}</p>
		{#if !ticked}<p class="m-0 flex items-center gap-1.5 text-fg-muted" data-file-not-ticked><Icon name="eye" size={12} />Open, not ticked: the composer doesn't read it until you tick it</p>{/if}
		<div class="flex flex-wrap items-center gap-2">
			{#if board.current && !board.readOnly}<Button variant="secondary" size="sm" onclick={oninsert}><Icon name="plus" size={14} />Insert into {board.current.title || "Untitled"}</Button>{/if}
			<label class="inline-flex items-center gap-1 text-fg" data-file-tick><Checkbox checked={ticked} label="Tick for the composer" onchange={(on) => board.picked.toggleBlock(block.id, on)} />Tick for the composer</label>
		</div>
		{#if path}
			<a class="inline-flex w-fit items-center gap-1.5 rounded-control px-1 text-small font-medium text-fg no-underline hover:bg-surface-hover" href={fileUrl(path)} download={"title" in block ? String(block.title) : undefined} data-file-download><Icon name="download" size={14} />Download</a>
		{/if}
	</div>
</div>
