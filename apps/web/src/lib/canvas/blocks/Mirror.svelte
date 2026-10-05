<script lang="ts">
	import { blockTitle, getBlock, noteFragmentName, type Block, type BlockOf } from "@yard/shared/canvas";
	import { NoteBlock } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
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
	const KIND: Partial<Record<Block["type"], string>> = { context: "GROUP", repo: "REPOSITORY", chatlog: "CHAT LOG" };
</script>

<!-- Turned off on this sheet, and drawn only because "Show hidden" is on: faded. -->
<div class={["h-full min-h-[64px]", block.hidden && "opacity-45"]} data-mirror={view.status} data-mirror-hidden={block.hidden ? "" : undefined}>
	{#if view.status === "ok" && source}
		{#if source.type === "note"}
			<NoteBlock author={source.by ?? "You"}>
				<RichEditor
					fragment={view.doc.getXmlFragment(noteFragmentName(source.id))}
					provider={view.provider}
					user={canvas.user}
					editable={selected && writable}
					{writable}
					blocks={false}
					compact
					placeholder={writable ? "Empty note · select it to write" : undefined}
				/>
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
			<div class="flex h-full flex-col gap-[4px] rounded-[10px] border border-line-soft bg-surface-3 px-[12px] py-[10px]">
				<span class="font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">{KIND[source.type] ?? source.type.toUpperCase()}</span>
				<span class="truncate text-[13px] font-medium text-fg">{blockTitle(source)}</span>
			</div>
		{/if}
	{:else}
		<!-- Nothing of the source is shown here, not its title: the person may not open its sheet, or it is gone. -->
		<div class="flex h-full min-h-[64px] flex-col items-start justify-center gap-[3px] rounded-[10px] border border-dashed border-line bg-surface-2 px-[12px] py-[10px]" role="note">
			{#if view.status === "no-access"}
				<span class="text-[12.5px] font-medium text-fg-2" data-mirror-placeholder="no-access">No access</span>
				<span class="text-[11.5px] leading-[1.4] text-fg-4">This block is on a sheet you cannot open.</span>
			{:else if view.status === "removed"}
				<span class="text-[12.5px] font-medium text-fg-2" data-mirror-placeholder="removed">Removed</span>
				<span class="text-[11.5px] leading-[1.4] text-fg-4">The original was deleted on its sheet. You can delete this one too.</span>
			{:else}
				<span class="text-[12px] text-fg-4" data-mirror-placeholder="loading">Loading…</span>
			{/if}
		</div>
	{/if}
</div>
