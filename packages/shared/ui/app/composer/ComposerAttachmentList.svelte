<script lang="ts">
	/*
	 * The files of a draft above the composer's bar. Pictures (and a video's first frame) come first as tiles that open
	 * large in the image lightbox, stepping through the draft's pictures; every other file is a chip with an icon for
	 * its kind, its name, its extension and size, and a text file's first lines on hover or focus. Progress, Retry and
	 * remove work on both. A picture the browser cannot draw (HEIC) falls back to a chip.
	 */
	import { escapeHtml as escape } from "../../../src/html.ts";
	import Icon from "../../Icon.svelte";
	import { cx } from "../../cx.ts";
	import type { IconName } from "../../icons.ts";
	import FilePeek from "../FilePeek.svelte";
	import ImageLightbox, { type LightboxImage } from "../ImageLightbox.svelte";
	import AttachmentTile from "./AttachmentTile.svelte";
	import { formatBytes } from "../../../src/format.ts";
	import { attachmentNote, type AttachmentItem, type AttachmentKind } from "./attachment-kind.ts";

	interface Props {
		attachments: AttachmentItem[];
		onremove: (id: string) => void;
		onretry?: (id: string) => void;
	}

	let { attachments, onremove, onretry }: Props = $props();

	/** Pictures the browser could not draw: they show as chips. */
	let broken = $state<Record<string, true>>({});
	/** The picture open in the lightbox (its id), and the text chip whose lines show. */
	let open = $state<string | null>(null);
	let peek = $state<{ id: string; anchor: HTMLElement } | null>(null);

	const tiles = $derived(attachments.filter((file) => file.thumb && !broken[file.id]));
	const chips = $derived(attachments.filter((file) => !file.thumb || broken[file.id]));
	const pictures = $derived<LightboxImage[]>(tiles.map((file) => ({ src: file.thumb!, name: file.name, location: file.path ?? "Not sent yet" })));
	const at = $derived(open ? tiles.findIndex((file) => file.id === open) : -1);
	const peeked = $derived(peek ? attachments.find((file) => file.id === peek!.id && file.excerpt !== undefined) : undefined);

	const ICON: Record<AttachmentKind, IconName> = { image: "image", video: "film", text: "file-text", pdf: "file", other: "paperclip" };
	const KIND: Record<AttachmentKind, string> = { image: "Image", video: "Video", text: "Text", pdf: "PDF", other: "File" };

	const pendingOf = (file: AttachmentItem) => file.progress !== undefined && file.progress < 1 && !file.error;

	function remove(id: string): void {
		if (peek?.id === id) peek = null;
		onremove(id);
	}
</script>

<ul class="m-0 flex list-none flex-wrap gap-1.5 px-2.5 pb-0.5 pt-1" aria-label="Attached files" data-composer-attachments>
	{#each tiles as file (file.id)}
		<li class="flex">
			<AttachmentTile
				data-attachment={file.name}
				name={file.name}
				thumb={file.thumb!}
				video={file.kind === "video"}
				progress={file.progress}
				error={file.error}
				onopen={() => (open = file.id)}
				onremove={() => remove(file.id)}
				onretry={file.error && onretry ? () => onretry(file.id) : undefined}
				onbroken={() => (broken = { ...broken, [file.id]: true })}
			/>
		</li>
	{/each}
	<!-- The pictures sit on a line of their own, above the chips. -->
	{#if tiles.length && chips.length}<li class="h-0 basis-full" role="presentation" aria-hidden="true"></li>{/if}
	{#each chips as file (file.id)}
		{@const pending = pendingOf(file)}
		{@const note = file.kind ? attachmentNote(file.name, file.size) : ""}
		<li
			class={cx("relative flex h-7 max-w-full items-center gap-1 overflow-hidden rounded-(--r-2) border pl-2 pr-0.5 text-(length:--text-sm)/(--lh)", file.error ? "border-danger bg-danger-bg text-danger-text" : "border-line bg-(--panel) text-fg")}
			data-attachment={file.name}
			data-attachment-kind={file.kind}
			data-attachment-state={file.error ? "failed" : pending ? "uploading" : "ready"}
			title={file.error ?? file.name}
		>
			<Icon name={file.kind ? ICON[file.kind] : "paperclip"} size={14} class="flex-none opacity-70" />
			{#if file.excerpt !== undefined}
				<button
					type="button"
					class="min-w-0 truncate border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) text-current outline-none focus-visible:underline"
					aria-label="Show the first lines of {file.name}"
					aria-expanded={peek?.id === file.id}
					data-attachment-peek
					onpointerenter={(e) => (peek = { id: file.id, anchor: e.currentTarget })}
					onpointerleave={() => (peek = null)}
					onfocus={(e) => (peek = { id: file.id, anchor: e.currentTarget })}
					onblur={() => (peek = null)}
					onclick={(e) => (peek = peek?.id === file.id ? null : { id: file.id, anchor: e.currentTarget })}
					onkeydown={(e) => e.key === "Escape" && peek && (e.stopPropagation(), (peek = null))}>{file.name}</button
				>
			{:else}
				<span class="min-w-0 truncate">{file.name}</span>
			{/if}
			{#if note && !file.error}<span class="flex-none text-(--text-2)" data-attachment-note>{note}</span>{/if}
			{#if file.error}<span class="min-w-0 truncate opacity-80">· {file.error}</span>{/if}
			{#if pending}<span class="flex-none tabular-nums text-(--text-2)">{Math.round((file.progress ?? 0) * 100)}%</span>{/if}
			{#if file.error && onretry}<button type="button" class="flex-none rounded-(--r-2) border-none bg-transparent px-1 text-(length:--text-sm)/(--lh) font-medium text-current hover:bg-(--hover)" data-attachment-retry onclick={() => onretry(file.id)}>Retry</button>{/if}
			<button type="button" aria-label="Remove {file.name}" onclick={() => remove(file.id)} class="grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-current opacity-70 transition-colors duration-150 hover:bg-(--hover) hover:opacity-100"><Icon name="x" size={14} /></button>
			{#if pending}
				<span
					class="absolute bottom-0 left-0 h-[2px] bg-info"
					style="width:{Math.round((file.progress ?? 0) * 100)}%"
					role="progressbar"
					aria-label="Uploading {file.name}"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round((file.progress ?? 0) * 100)}
				></span>
			{/if}
		</li>
	{/each}
</ul>

{#if peek && peeked}
	<FilePeek
		anchor={peek.anchor}
		name={peeked.name}
		location={peeked.path ?? "Not sent yet"}
		meta={[peeked.kind ? KIND[peeked.kind] : "", peeked.size !== undefined ? formatBytes(peeked.size) : ""].filter(Boolean).join(" · ")}
		status="ready"
		lines={peeked.excerpt ? peeked.excerpt.split("\n").map((line, i) => ({ n: i + 1, html: escape(line) })) : []}
		footer={null}
	/>
{/if}

{#if at >= 0}
	<ImageLightbox images={pictures} index={at} comment="" onindex={(index) => (open = tiles[index]?.id ?? null)} onclose={() => (open = null)} />
{/if}
