<script lang="ts" module>
	/** One line of the excerpt: its number and its markup (escaped or highlighted by the caller). */
	export interface FilePeekLine {
		n: number;
		html: string;
	}
</script>

<script lang="ts">
	import { portal } from "../anchor.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import { floating } from "../controls/floating.ts";

	interface Props {
		/** The link the card belongs to. */
		anchor: HTMLElement | null;
		/** The file's name, e.g. `BulkActionBar.tsx`. */
		name: string;
		/** Where it is, as a terminal shows it: `~/atlas/web/src/components`. */
		location: string;
		/** Language, lines and size: `TypeScript, 182 lines, 5.4 KB`. */
		meta?: string;
		status: "loading" | "ready" | "binary" | "error";
		lines?: FilePeekLine[];
		/** The line the link points at. */
		mark?: number;
		/** A thumbnail, for images. */
		image?: string;
		error?: string;
		/** Drawn where it stands instead of floating next to `anchor` (the design-system catalog). */
		inline?: boolean;
		/** The pointer came onto the card: it stays open. */
		onenter?: () => void;
		onleave?: () => void;
	}

	let { anchor, name, location, meta, status, lines = [], mark, image, error, inline = false, onenter, onleave }: Props = $props();

	const CARD = "w-[360px] max-w-[calc(100vw-16px)] overflow-hidden rounded-panel border border-line-strong bg-surface text-fg shadow-overlay";
</script>

{#snippet body()}
	<div class="flex min-w-0 items-start gap-[8px] border-b border-line px-[10px] py-[8px]">
		<Icon name="file" size={16} class="mt-0.5 flex-none text-fg-muted" />
		<div class="flex min-w-0 flex-1 flex-col gap-[1px]">
			<span class="truncate font-mono text-small text-fg">{name}</span>
			<span class="truncate font-mono text-small text-fg-muted" title={location}>{location}</span>
			{#if meta}<span class="truncate text-small text-fg-muted">{meta}</span>{/if}
		</div>
	</div>
	{#if status === "loading"}
		<div class="flex flex-col gap-[6px] px-[10px] py-[10px]">
			<Skeleton width="70%" />
			<Skeleton width="90%" />
			<Skeleton width="50%" />
		</div>
	{:else if status === "ready"}
		{#if lines.length}
			<pre class="hljs-host m-0 max-h-[180px] overflow-hidden py-[6px] font-mono text-small"><code class="flex flex-col">{#each lines as line (line.n)}<span class={cx("flex min-w-0 gap-[10px] px-[10px]", line.n === mark && "bg-accent-subtle")}><span class="w-[28px] flex-none select-none text-right text-fg-muted">{line.n}</span><span class="min-w-0 whitespace-pre text-fg"><!-- eslint-disable-next-line svelte/no-at-html-tags -- escaped or highlighted by the caller -->{@html line.html}</span></span>{/each}</code></pre>
		{:else}
			<p class="m-0 px-[10px] py-[10px] text-small text-fg-muted">Empty file</p>
		{/if}
	{:else if status === "binary"}
		{#if image}
			<div class="grid place-items-center bg-bg px-[10px] py-[10px]"><img src={image} alt={name} class="max-h-[160px] max-w-full rounded-control object-contain" /></div>
		{:else}
			<p class="m-0 px-[10px] py-[10px] text-small text-fg-muted">Binary file</p>
		{/if}
	{:else}
		<p class="m-0 px-[10px] py-[10px] text-small text-fg-muted">{error || "Could not read the file."}</p>
	{/if}
	<div class="border-t border-line px-[10px] py-[5px] text-small text-fg-muted">Click to open{mark ? ` at line ${mark}` : ""}</div>
{/snippet}

{#if inline}
	<div class={CARD} data-file-peek>{@render body()}</div>
{:else}
	<div use:portal use:floating={{ anchor, placement: "top-start", gap: 6 }} role="tooltip" data-file-peek class={cx("z-[80]", CARD)} onpointerenter={onenter} onpointerleave={onleave}>
		{@render body()}
	</div>
{/if}
