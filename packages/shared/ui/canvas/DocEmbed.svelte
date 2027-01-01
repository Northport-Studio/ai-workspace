<script lang="ts" module>
	import { plural } from "../../src/format.ts";
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	/** A screen of a prototype as an embed shows it. */
	export interface DocEmbedScreen {
		id: string;
		name: string;
		src: string;
		comments: number;
	}

	/** What a block placed in a doc shows. Plain data: the host looks the block up and fills this in. */
	export interface DocEmbedData {
		id: string;
		kind: "note" | "image" | "file" | "link" | "code" | "repo" | "doc" | "project" | "prototype" | "canvas" | "spec" | "report" | "run" | "app" | "other" | "missing";
		icon: IconName;
		/** The kind in a word: "Note", "Image", "PDF". */
		label: string;
		title: string;
		/** "you", "Alex", "Agent". */
		by?: string;
		/** "5 d ago". */
		age?: string;
		/** A few lines of text: a note's first lines, a link's description, a file's summary. */
		text?: string;
		/** An image's address, or a link's picture. */
		src?: string;
		/** A second line: a file's kind and size, a link's site, a code excerpt's path and lines, a project's progress. */
		meta?: string;
		/** Where it is kept on the board: "from Files", "In Projects". */
		from?: string;
		/** A code excerpt's lines, with the number of the first. */
		lines?: { from: number; text: string[] };
		/** A project's progress: "Working 4/9". */
		status?: string;
		/** A prototype's kept screens. */
		screens?: DocEmbedScreen[];
		/** "Used whole: 4 kept screens and their 4 comments. 2 screens not kept are left out." */
		note?: string;
		/** New since it was placed: the agent filed it here a moment ago. */
		fresh?: boolean;
		/** A project's report as HTML (rendered and sanitized by the host); absent while it is read. */
		html?: string;
		/**
		 * What it is in a word, at the right of a typed card: "Linked file", "Repo", "Doc", "Prototype", "Project",
		 * "Research". With it, the block on its own is one row (icon, title, `meta`) instead of its whole content.
		 */
		tag?: string;
		/** A small picture in place of the icon on a typed card (a prototype's first screen); "" for its empty frame. */
		thumb?: string;
		/** A run's or an app's state as a word (`status`) has it: how the status chip is coloured. */
		tone?: StatusTone;
		/** A run's or an app's page: "Open" goes there. */
		href?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import ChatMessage from "../app/ChatMessage.svelte";
	import Status from "../Status.svelte";

	interface Props {
		data: DocEmbedData;
		/** One card of a Cards block (small), or the block on its own (full width). */
		size: "card" | "full";
		/** Opening it (its title, Preview, Open). */
		onopen?: () => void;
		/** A prototype's screen: "Don't keep" on hover. */
		ondropscreen?: (screenId: string) => void;
		/** Folded to one row (a prototype on its own, a canvas until it is expanded); `ontoggle` folds and unfolds it. */
		collapsed?: boolean;
		ontoggle?: (collapsed: boolean) => void;
		/** A canvas expanded: its quick view, drawn by the host (read-only, it pans). */
		preview?: Snippet;
		/** A canvas: "Full screen", the same read-only view over the page. */
		onfullscreen?: () => void;
	}

	let { data, size, onopen, ondropscreen, collapsed = false, ontoggle, preview, onfullscreen }: Props = $props();
</script>

{#snippet head()}
	<span class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<Icon name={data.icon} size={14} class="flex-none" />
		<span class="flex-none">{data.label}</span>
		{#if data.by || data.age}<span class="min-w-0 flex-1 truncate">· {[data.by, data.age].filter(Boolean).join(", ")}</span>{:else}<span class="flex-1"></span>{/if}
		{#if data.fresh}<span class="flex-none rounded-(--r-2) bg-(--accent-soft) px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-text">New</span>{/if}
	</span>
{/snippet}

<!-- A typed card's one row: its picture or icon, its title and what it is, and the tag. -->
{#snippet typed()}
	<span class="flex min-w-0 items-center gap-3">
		{#if data.thumb !== undefined}
			<span class="h-11 w-[72px] flex-none overflow-hidden rounded-(--r-2) border border-line bg-bg">
				{#if data.thumb}<img src={data.thumb} alt="" class="h-full w-full object-cover object-top" loading="lazy" draggable="false" />{/if}
			</span>
		{:else}
			<Icon name={data.icon} size={20} class="flex-none text-(--text-2)" />
		{/if}
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<button type="button" class="m-0 min-w-0 truncate border-none bg-transparent p-0 text-left text-(length:--text-md)/(--lh) font-semibold text-fg hover:underline disabled:hover:no-underline" onclick={onopen} disabled={!onopen || data.kind === "missing"}>{data.title}</button>
			{#if data.meta}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{data.meta}</span>{/if}
		</span>
		{#if data.fresh}<span class="flex-none rounded-(--r-2) bg-(--accent-soft) px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-text">New</span>{/if}
		<span class={cx("flex-none rounded-full border px-2 text-(length:--text-sm)/(--lh)", data.kind === "project" ? "border-accent-text bg-(--accent-soft) text-accent-text" : "border-line bg-bg text-(--text-2)")} data-embed-tag>{data.tag}</span>
	</span>
{/snippet}

{#if data.kind === "run" || data.kind === "app"}
	<!-- A run or a hosted app, in a card or on its own line: what it is, its state as a word with its tone, and Open. -->
	<article class={cx("flex min-w-0 flex-col gap-1.5 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5 text-fg", size === "card" && "h-full")} data-doc-embed={data.kind} data-embed-size={size} data-block={data.id}>
		<span class="flex min-w-0 items-center gap-2">
			<Icon name={data.icon} size={size === "card" ? 14 : 16} class="flex-none text-(--text-2)" />
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="truncate text-(length:--text-md)/(--lh) font-semibold" data-embed-title>{data.title}</span>
				<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-embed-meta>{[data.label, data.meta].filter(Boolean).join(" · ")}</span>
			</span>
			{#if data.status && size === "full"}<span class="flex-none" data-embed-status={data.tone ?? "neutral"}><Status label={data.status} tone={data.tone ?? "neutral"} /></span>{/if}
			{#if data.href}
				<a class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg no-underline hover:bg-(--hover)" href={data.href} data-embed-open onclick={onopen ? (e) => { e.preventDefault(); onopen(); } : undefined}><Icon name="external-link" size={12} />Open</a>
			{:else if onopen}
				<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-embed-open onclick={onopen}><Icon name="external-link" size={12} />Open</button>
			{/if}
		</span>
		{#if data.status && size === "card"}<span class="flex" data-embed-status={data.tone ?? "neutral"}><Status label={data.status} tone={data.tone ?? "neutral"} /></span>{/if}
		{#if data.text}<span class="line-clamp-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{data.text}</span>{/if}
	</article>
{:else if size === "card"}
	<article class="flex h-full min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5 text-fg" data-doc-embed={data.kind} data-embed-size="card" data-block={data.id}>
		{@render head()}
		{#if data.kind === "image" && data.src}
			<img src={data.src} alt="" class="aspect-[16/10] w-full rounded-(--r-2) border border-line object-cover" loading="lazy" draggable="false" />
		{/if}
		<button type="button" class="m-0 line-clamp-2 border-none bg-transparent p-0 text-left text-(length:--text-md)/(--lh) font-medium text-fg hover:underline" onclick={onopen} disabled={!onopen || data.kind === "missing"}>{data.title}</button>
		{#if data.text}<span class="line-clamp-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{data.text}</span>{/if}
		{#if data.meta}<span class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><span class="truncate">{data.meta}</span></span>{/if}
		{#if data.status}<span class="text-(length:--text-sm)/(--lh) font-medium text-accent-text">{data.status}</span>{/if}
	</article>
{:else if data.kind === "image"}
	<figure class="m-0 flex flex-col gap-1.5" data-doc-embed="image" data-embed-size="full" data-block={data.id}>
		{#if data.src}
			<button type="button" class="block w-full cursor-zoom-in border-none bg-transparent p-0" onclick={onopen} aria-label={`Open ${data.title}`}>
				<img src={data.src} alt={data.title} class="block w-full rounded-(--r-3) border border-line" loading="lazy" draggable="false" />
			</button>
		{/if}
		<figcaption class="text-(length:--text-sm)/(--lh) text-(--text-2)">{data.title}{data.by ? ` · ${data.by}` : ""}</figcaption>
	</figure>
{:else if data.kind === "report"}
	<!-- A project's report, large: what the agent wrote up when the work was done, with its pictures. -->
	<section class="flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-3" data-doc-embed="report" data-embed-size="full" data-block={data.id}>
		<span class="flex min-w-0 items-center gap-2">
			<Icon name="file-text" size={16} class="flex-none text-(--text-2)" />
			<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">Report{data.meta ? ` · ${data.meta}` : ""}{data.age ? ` · ${data.age}` : ""}</span>
			{#if onopen}<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-report-open onclick={onopen}><Icon name="external-link" size={12} />Open report</button>{/if}
		</span>
		<h3 class="m-0 text-h3 font-bold text-fg [overflow-wrap:anywhere]">{data.title}</h3>
		{#if data.html}
			<div class="max-h-[560px] min-w-0 overflow-auto" data-report-body><ChatMessage role="assistant" html={data.html} /></div>
		{:else if data.text}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{data.text}</span>
		{/if}
	</section>
{:else if data.kind === "canvas" && collapsed}
	<!-- A canvas in a doc starts as one row; Expand shows its quick view in place. -->
	<section class="flex min-w-0 items-center gap-2 rounded-(--r-3) border border-line bg-(--panel) px-3 py-1.5" data-doc-embed="canvas" data-embed-size="compact" data-block={data.id}>
		<Icon name={data.icon} size={14} class="flex-none text-(--text-2)" />
		<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)">
			{#if onopen}<button type="button" class="m-0 border-none bg-transparent p-0 text-left font-semibold text-fg hover:underline" data-embed-title onclick={onopen}>{data.title}</button>{:else}<span class="font-semibold">{data.title}</span>{/if}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-embed-meta>· {data.meta ?? data.label}</span>
		</span>
		{#if ontoggle}<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-embed-expand title="Expand" onclick={() => ontoggle(false)}><Icon name="chevron-down" size={12} />Expand</button>{/if}
	</section>
{:else if data.kind === "canvas"}
	<section class="flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-3" data-doc-embed="canvas" data-embed-size="full" data-block={data.id}>
		<span class="flex min-w-0 flex-wrap items-center gap-2">
			<Icon name={data.icon} size={16} class="flex-none text-(--text-2)" />
			<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)"><span class="font-semibold">{data.title}</span> <span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-embed-meta>· {data.meta ?? data.label}</span></span>
			{#if onopen}<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-embed-open onclick={onopen}><Icon name="external-link" size={12} />Open</button>{/if}
			{#if onfullscreen}<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-embed-fullscreen onclick={onfullscreen}><Icon name="maximize-2" size={12} />Full screen</button>{/if}
			{#if ontoggle}<button type="button" class="inline-flex h-7 w-7 flex-none items-center justify-center rounded-(--r-2) border border-line bg-bg text-fg hover:bg-(--hover)" data-embed-collapse aria-label="Collapse" title="Collapse" onclick={() => ontoggle(true)}><Icon name="chevron-up" size={12} /></button>{/if}
		</span>
		{#if preview}
			<div class="h-[360px] min-w-0 overflow-hidden rounded-(--r-2) border border-line" data-embed-preview>{@render preview()}</div>
		{:else if data.text}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{data.text}</span>
		{/if}
	</section>
{:else if data.kind === "prototype" && collapsed}
	<section class="flex min-w-0 items-center gap-2 rounded-(--r-3) border border-line bg-(--panel) px-3 py-1.5" data-doc-embed="prototype" data-embed-size="compact" data-block={data.id}>
		<Icon name="layout-grid" size={14} class="flex-none text-(--text-2)" />
		<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)"><span class="font-semibold">{data.title}</span> <span class="text-(length:--text-sm)/(--lh) text-(--text-2)">· Prototype{data.meta ? ` · ${data.meta}` : ""}</span></span>
		{#if data.screens?.length}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{plural(data.screens.length, "screen")}</span>{/if}
		{#if ontoggle}<button type="button" class="inline-flex h-7 w-7 flex-none items-center justify-center rounded-(--r-2) border border-line bg-bg text-fg hover:bg-(--hover)" data-embed-expand aria-label="Expand" title="Expand" onclick={() => ontoggle(false)}><Icon name="chevron-down" size={12} /></button>{/if}
	</section>
{:else if data.kind === "prototype"}
	<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-3" data-doc-embed="prototype" data-embed-size="full" data-block={data.id}>
		{#if data.tag}
			{@render typed()}
		{:else}
			<span class="flex min-w-0 items-center gap-2">
				<Icon name="layout-grid" size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)"><span class="font-semibold">{data.title}</span> <span class="text-(length:--text-sm)/(--lh) text-(--text-2)">· Prototype{data.meta ? ` · ${data.meta}` : ""}</span></span>
				{#if onopen}<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" onclick={onopen}><Icon name="external-link" size={12} />Open</button>{/if}
				{#if ontoggle}<button type="button" class="inline-flex h-7 w-7 flex-none items-center justify-center rounded-(--r-2) border border-line bg-bg text-fg hover:bg-(--hover)" data-embed-collapse aria-label="Collapse" title="Collapse" onclick={() => ontoggle(true)}><Icon name="chevron-up" size={12} /></button>{/if}
			</span>
		{/if}
		{#if data.screens?.length}
			<div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
				{#each data.screens as screen (screen.id)}
					<div class="group relative flex flex-col gap-1" data-embed-screen={screen.id}>
						<img src={screen.src} alt="" class="aspect-[16/10] w-full rounded-(--r-2) border border-line object-cover object-top" loading="lazy" />
						<span class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh)">
							<span class="min-w-0 flex-1 truncate text-fg">{screen.name}</span>
							<span class="inline-flex flex-none items-center gap-0.5 text-(--text-2)"><Icon name="message-circle" size={12} />{screen.comments}</span>
						</span>
						{#if ondropscreen}
							<button type="button" class="absolute right-1.5 top-1.5 hidden h-6 items-center rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg shadow-overlay group-hover:inline-flex" data-drop-screen onclick={() => ondropscreen(screen.id)}>Don't keep</button>
						{/if}
					</div>
				{/each}
			</div>
		{:else}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No screens yet.</span>
		{/if}
		{#if data.note}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-embed-note>{data.note}</span>{/if}
	</section>
{:else if data.tag}
	<article class="flex min-w-0 flex-col rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5" data-doc-embed={data.kind} data-embed-size="full" data-block={data.id}>
		{@render typed()}
	</article>
{:else}
	<article class="flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5" data-doc-embed={data.kind} data-embed-size="full" data-block={data.id}>
		{@render head()}
		<span class="flex min-w-0 items-center gap-2">
			<button type="button" class="m-0 min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-(length:--text-md)/(--lh) font-semibold text-fg hover:underline" onclick={onopen} disabled={!onopen || data.kind === "missing"}>{data.title}</button>
			{#if data.from}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{data.from}</span>{/if}
			{#if onopen && (data.kind === "file" || data.kind === "spec")}<button type="button" class="inline-flex h-7 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-bg px-2.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" onclick={onopen}><Icon name="eye" size={12} />Preview</button>{/if}
		</span>
		{#if data.meta}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{data.meta}</span>{/if}
		{#if data.status}<span class="text-(length:--text-sm)/(--lh) font-medium text-accent-text">{data.status}</span>{/if}
		{#if data.lines}
			<pre class="m-0 max-h-[280px] overflow-auto rounded-(--r-2) border border-line bg-bg p-2 font-mono text-(length:--text-sm)/(--lh) leading-5 text-fg"><code>{#each data.lines.text as line, i (i)}<span class="mr-3 inline-block w-8 select-none text-right text-(--text-2)">{data.lines.from + i}</span>{line}{"\n"}{/each}</code></pre>
		{:else if data.text}
			<span class="line-clamp-4 whitespace-pre-line text-(length:--text-sm)/(--lh) text-(--text-2)">{data.text}</span>
		{/if}
		{#if data.src && data.kind === "link"}<img src={data.src} alt="" class="max-h-[200px] w-full rounded-(--r-2) border border-line object-cover" loading="lazy" />{/if}
	</article>
{/if}
