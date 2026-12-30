<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One line of the excerpt: its number and its markup (escaped or highlighted by the caller). */
	export interface FilePeekLine {
		n: number;
		html: string;
	}

	/** Something that refers to a file: a doc that places it, a project that started from it. */
	export interface FileReference {
		id: string;
		label: string;
		icon: IconName;
	}
</script>

<script lang="ts">
	import { portal, type Placement } from "../anchor.ts";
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
		/** Kind, lines and size: `TypeScript, 182 lines, 5.4 KB`. */
		meta?: string;
		/** Who changed it last, and when: `edited 2 h ago by Henrik`. */
		edited?: string;
		/** The docs and projects that refer to the file, as chips under the excerpt. */
		refs?: FileReference[];
		/** Where the card stands next to `anchor`: above a link in the chat, beside a row of a file tree. */
		placement?: Placement;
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
		/** The line at the foot of the card; null for none. Left out: "Click to open". */
		footer?: string | null;
	}

	let { anchor, name, location, meta, edited, refs = [], placement = "top-start", status, lines = [], mark, image, error, inline = false, onenter, onleave, footer }: Props = $props();
	const facts = $derived([meta, edited].filter(Boolean).join(" · "));

	const CARD = "w-[360px] max-w-[calc(100vw-16px)] overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) text-fg shadow-overlay";
</script>

{#snippet body()}
	<div class="flex min-w-0 items-start gap-[8px] border-b border-line px-[10px] py-[8px]">
		<Icon name="file" size={16} class="mt-0.5 flex-none text-(--text-2)" />
		<div class="flex min-w-0 flex-1 flex-col gap-[1px]">
			<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{name}</span>
			<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={location}>{location}</span>
			{#if facts}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-file-peek-facts>{facts}</span>{/if}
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
			<pre class="hljs-host m-0 max-h-[180px] overflow-hidden py-[6px] font-mono text-(length:--text-sm)/(--lh)"><code class="flex flex-col">{#each lines as line (line.n)}<span class={cx("flex min-w-0 gap-[10px] px-[10px]", line.n === mark && "bg-accent-subtle")}><span class="w-[28px] flex-none select-none text-right text-(--text-2)">{line.n}</span><span class="min-w-0 whitespace-pre text-fg"><!-- eslint-disable-next-line svelte/no-at-html-tags -- escaped or highlighted by the caller -->{@html line.html}</span></span>{/each}</code></pre>
		{:else}
			<p class="m-0 px-[10px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">Empty file</p>
		{/if}
	{:else if status === "binary"}
		{#if image}
			<div class="grid place-items-center bg-bg px-[10px] py-[10px]"><img src={image} alt={name} class="max-h-[160px] max-w-full rounded-(--r-2) object-contain" /></div>
		{:else}
			<p class="m-0 px-[10px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">Binary file</p>
		{/if}
	{:else}
		<p class="m-0 px-[10px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">{error || "Could not read the file."}</p>
	{/if}
	{#if refs.length}
		<div class="flex flex-wrap items-center gap-[6px] border-t border-line px-[10px] py-[8px]" data-file-peek-refs>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Referenced in</span>
			{#each refs as ref (ref.id)}
				<span class="inline-flex h-6 min-w-0 max-w-full items-center gap-[6px] rounded-full border border-line bg-(--panel) px-[8px] text-(length:--text-sm)/(--lh) text-fg"><Icon name={ref.icon} size={12} class="flex-none text-(--text-2)" /><span class="truncate">{ref.label}</span></span>
			{/each}
		</div>
	{/if}
	{#if footer !== null}<div class="border-t border-line px-[10px] py-[5px] text-(length:--text-sm)/(--lh) text-(--text-2)">{footer ?? `Click to open${mark ? ` at line ${mark}` : ""}`}</div>{/if}
{/snippet}

{#if inline}
	<div class={CARD} data-file-peek>{@render body()}</div>
{:else}
	<div use:portal use:floating={{ anchor, placement, gap: 6 }} role="tooltip" data-file-peek class={cx("z-[80]", CARD)} onpointerenter={onenter} onpointerleave={onleave}>
		{@render body()}
	</div>
{/if}
