<script lang="ts">
	/* A reference inside a document: a chip inside a sentence, or a `Card`. It points at something and leaves it there. */
	import { Card, cx, Icon, REFERENCE_ICON, type ReferenceKind } from "@yard/shared/ui";

	interface Props {
		kind: ReferenceKind;
		/** What the thing is called now. */
		title: string;
		/** The kind in a word, as on the board: `Note`, `Repository`, `PDF`. */
		label?: string;
		/** Second fact: a file's size, a repository's branch, a link's address. */
		meta?: string;
		/** Image address: an image reference shows the picture. Without it, or when it does not load, it shows as a row. */
		src?: string;
		/** The thing is gone (or was never there). */
		missing?: boolean;
		/** A chip inside a sentence instead of a card of its own. */
		inline?: boolean;
		/** Smaller, for notes on the canvas. */
		compact?: boolean;
		/** Pressed: open what it points at. Without it the reference is not a control. */
		onopen?: () => void;
		/** A prototype's kept screens: on a line of its own it shows them as a strip of pictures. */
		screens?: { id: string; name: string; src: string }[];
		/** One of the screens was pressed. */
		onscreen?: (screenId: string) => void;
		/** A few lines of it (a note's first lines, a link's description), on a card of its own line. */
		text?: string;
		/** A small picture in place of its icon (a link's picture, a prototype's first screen). */
		thumb?: string;
		/** Its state in a word or two, beside the title. */
		status?: string;
	}

	let { kind, title, label, meta, src, missing = false, inline = false, compact = false, onopen, screens, onscreen, text, thumb, status }: Props = $props();
	let thumbFailed = $state<string | null>(null); // ui-state: the small picture's address that failed to load
	const showThumb = $derived(!!thumb && !missing && thumbFailed !== thumb && kind !== "image");
	const strip = $derived(!inline && !missing && !!screens?.length);

	/** The address that failed to load, so a new address gets its own try. */
	let failed = $state<string | null>(null); // ui-state: the image address that failed to load
	const picture = $derived(kind === "image" && !inline && !missing && !!src && failed !== src);
	const facts = $derived([label, meta].filter(Boolean).join(", "));
	const hint = $derived(missing ? `${title}: ${meta ?? "missing"}` : onopen ? `Open ${title}` : title);

	function key(event: KeyboardEvent) {
		if (!onopen || (event.key !== "Enter" && event.key !== " ")) return;
		event.preventDefault();
		onopen();
	}
</script>

<!-- A reference inside a document: it points at something on the canvas and leaves it there. -->
{#if inline}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<span
		role={onopen ? "button" : undefined}
		tabindex={onopen ? -1 : undefined}
		title={hint}
		data-reference-chip
		class={cx(
			"inline-flex max-w-full items-center gap-1 rounded-(--r-2) px-1.5 align-baseline text-[length:max(0.875rem,0.92em)] font-medium [overflow-wrap:anywhere]",
			missing ? "border border-dashed border-line-strong text-(--text-2) line-through decoration-(--text-2)" : "bg-(--hover) text-fg",
			onopen && !missing && "cursor-pointer hover:bg-(--press)",
		)}
		onclick={onopen}
		onkeydown={key}
	>
		<Icon name={REFERENCE_ICON[kind]} size={14} class="flex-none text-(--text-2)" />
		<span class="min-w-0">{title}</span>
	</span>
{:else}
	<Card layout="item" {title} description={facts || undefined} {compact} {missing} {onopen} hover={hint} data={{ "data-reference-card": "" }}>
		{#snippet media()}
			{#if strip}
				<!-- A prototype: its kept screens, each opening the review on it. -->
				<div class={cx("grid gap-2 border-b border-line bg-(--hover) p-2", compact ? "grid-cols-3" : "grid-cols-[repeat(auto-fill,minmax(128px,1fr))]")} data-reference-screens>
					{#each screens! as screen (screen.id)}
						<button
							type="button"
							class="m-0 flex min-w-0 flex-col gap-1 rounded-(--r-2) border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) text-fg hover:text-accent-text"
							title={`Open ${screen.name}`}
							data-reference-screen={screen.id}
							onclick={(event) => {
								event.stopPropagation();
								if (onscreen) onscreen(screen.id);
								else onopen?.();
							}}
						>
							<img src={screen.src} alt={screen.name} draggable="false" loading="lazy" class="aspect-[16/10] w-full select-none rounded-(--r-2) border border-line bg-bg object-cover object-top" />
							<span class="min-w-0 truncate">{screen.name}</span>
						</button>
					{/each}
				</div>
			{:else if picture}
				<!-- At its own size, never blown up: a small picture stays small. -->
				<div class="flex justify-center border-b border-line bg-(--hover)">
					<img {src} alt={title} draggable="false" class={cx("block max-w-full select-none object-contain", compact ? "max-h-[160px]" : "max-h-[260px]")} onerror={() => (failed = src ?? null)} />
				</div>
			{/if}
		{/snippet}
		{#snippet leading()}
			{#if showThumb && !compact}
				<span class="thumb" data-reference-thumb><img src={thumb} alt="" draggable="false" loading="lazy" onerror={() => (thumbFailed = thumb ?? null)} /></span>
			{:else}
				<span class={cx("grid flex-none place-items-center rounded-(--r-2) bg-(--hover) text-(--text-2)", compact ? "h-6 w-6" : "h-7 w-7")}>
					<Icon name={REFERENCE_ICON[kind]} size={16} />
				</span>
			{/if}
		{/snippet}
		{#snippet badges()}
			{#if status && !compact}<span class="p-badge" data-reference-status>{status}</span>{/if}
		{/snippet}
		{#snippet details()}
			{#if text && !compact && !missing}<span class="preview" data-reference-preview>{text}</span>{/if}
		{/snippet}
		{#snippet actions()}
			{#if onopen && !missing}<Icon name="maximize-2" size={16} class="flex-none text-(--text-2)" />{/if}
		{/snippet}
	</Card>
{/if}

<style>
	/* A few lines of what it points at, under its facts. */
	.preview {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
		white-space: pre-line;
		overflow-wrap: anywhere;
		margin-top: 2px;
		font-size: var(--text-sm);
		line-height: var(--lh);
		color: var(--text-2);
	}
	.thumb {
		flex: none;
		width: 56px;
		height: 36px;
		overflow: hidden;
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
		background: var(--hover);
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: top;
	}
</style>
