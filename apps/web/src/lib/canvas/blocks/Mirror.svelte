<script lang="ts">
	import { blockTitle, getBlock, noteFragmentName, type Block, type BlockOf } from "@yard/shared/canvas";
	import { NoteBlock, Tag } from "@yard/shared/ui";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import type { CanvasState } from "../canvas.svelte.ts";
	import Code from "./Code.svelte";
	import File from "./File.svelte";
	import Image from "./Image.svelte";
	import Link from "./Link.svelte";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"mirror">;
		selected: boolean;
	}

	let { canvas, block, selected }: Props = $props();

	const view = $derived(canvas.mirrorView(block));
	const source = $derived(view.status === "ok" ? view.block : null);
	/** A mirrored note is written in where it is shown, once it is selected: the text is the source's, on every sheet. */
	const writable = $derived(view.status === "ok" && view.canEdit && !canvas.readOnly);
	/** An excerpt names its repository by its repo block, which is on the source's sheet: here it names the directory itself. */
	const code = $derived.by((): BlockOf<"code"> | null => {
		if (view.status !== "ok" || view.block.type !== "code") return null;
		const repo = view.block.repoBlockId ? getBlock(view.doc, view.block.repoBlockId) : null;
		return { ...view.block, repoBlockId: "", repo: repo?.type === "repo" ? repo.slug : view.block.repo };
	});
	const KIND: Partial<Record<Block["type"], string>> = { context: "Group", repo: "Repository", chatlog: "Chat log" };
</script>

<!-- Turned off on this sheet, and drawn only because "Show hidden" is on: a dashed outline marks it (fading it would fade its text below AA). -->
<div class="relative h-full min-h-[64px]" data-mirror={view.status} data-mirror-hidden={block.hidden ? "" : undefined}>
	{#if block.hidden}
		<span class="pointer-events-none absolute -inset-[3px] z-[1] rounded-(--r-3) border border-dashed border-line-strong" aria-hidden="true"></span>
		<span class="sr-only">Hidden on this sheet.</span>
	{/if}
	{#if view.status === "ok" && source}
		{#if source.type === "note"}
			<NoteBlock author={source.by ?? "You"}>
				{#if LoadedEditor}<LoadedEditor
					label="Note"
					fragment={view.doc.getXmlFragment(noteFragmentName(source.id))}
					provider={view.provider}
					user={canvas.user}
					editable={selected && writable}
					{writable}
					blocks={false}
					compact
					placeholder={writable ? "Empty note. Select it to write." : undefined}
				/>{/if}
			</NoteBlock>
		{:else if source.type === "image"}
			<Image {canvas} block={source} />
		{:else if source.type === "file"}
			<File {canvas} block={source} />
		{:else if source.type === "link"}
			<Link {canvas} block={source} />
		{:else if code}
			<Code {canvas} block={code} />
		{:else}
			<div class="flex h-full flex-col items-start gap-1.5 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5">
				<Tag>{KIND[source.type] ?? source.type.charAt(0).toUpperCase() + source.type.slice(1)}</Tag>
				<span class="max-w-full truncate text-(length:--text-md)/(--lh) font-semibold text-fg">{blockTitle(source)}</span>
			</div>
		{/if}
	{:else}
		<!-- Nothing of the source is shown here, not its title: the person may not open its sheet, or it is gone. -->
		<div class="flex h-full min-h-[64px] flex-col items-start justify-center gap-1 rounded-(--r-3) border border-dashed border-line-strong bg-(--panel) px-3 py-2.5" role="note">
			{#if view.status === "no-access"}
				<span class="text-(length:--text-md)/(--lh) font-semibold text-fg" data-mirror-placeholder="no-access">No access</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This block is on a sheet you cannot open.</span>
			{:else if view.status === "removed"}
				<span class="text-(length:--text-md)/(--lh) font-semibold text-fg" data-mirror-placeholder="removed">Removed</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The original was deleted on its sheet. You can delete this one too.</span>
			{:else}
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-mirror-placeholder="loading">Loading…</span>
			{/if}
		</div>
	{/if}
</div>
