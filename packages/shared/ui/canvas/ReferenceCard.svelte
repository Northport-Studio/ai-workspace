<script lang="ts" module>
	/** What a reference points at, for its icon. */
	export type ReferenceCardKind = "image" | "file" | "link" | "note" | "context" | "code" | "repo" | "block" | "doc" | "project" | "prototype" | "canvas" | "research" | "branch" | "pr";

	const ICON = { image: "image", file: "file", link: "link", note: "note", context: "folder", code: "code", repo: "repo", block: "note", doc: "file-text", project: "folder", prototype: "square-dashed", canvas: "grid", research: "search", branch: "branch", pr: "pull-request" } as const;
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		kind: ReferenceCardKind;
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
	}

	let { kind, title, label, meta, src, missing = false, inline = false, compact = false, onopen }: Props = $props();

	/** The address that failed to load, so a new address gets its own try. */
	let failed = $state<string | null>(null);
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
			"inline-flex max-w-full items-center gap-1 rounded-control px-1.5 align-baseline text-[length:max(0.875rem,0.92em)] font-medium [overflow-wrap:anywhere]",
			missing ? "border border-dashed border-line-strong text-fg-muted line-through decoration-fg-muted" : "bg-surface-hover text-fg",
			onopen && !missing && "cursor-pointer hover:bg-surface-active",
		)}
		onclick={onopen}
		onkeydown={key}
	>
		<Icon name={ICON[kind]} size={14} class="flex-none text-fg-muted" />
		<span class="min-w-0">{title}</span>
	</span>
{:else}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		role={onopen ? "button" : undefined}
		tabindex={onopen ? -1 : undefined}
		title={hint}
		data-reference-card
		class={cx(
			"flex flex-col overflow-hidden rounded-panel border",
			missing ? "border-dashed border-line-strong bg-transparent" : "border-line bg-surface",
			onopen && "cursor-pointer transition-colors duration-150 hover:border-line-strong",
		)}
		onclick={onopen}
		onkeydown={key}
	>
		{#if picture}
			<!-- At its own size, never blown up: a small picture stays small. -->
			<div class="flex justify-center border-b border-line bg-surface-hover">
				<img {src} alt={title} draggable="false" class={cx("block max-w-full select-none object-contain", compact ? "max-h-[160px]" : "max-h-[260px]")} onerror={() => (failed = src ?? null)} />
			</div>
		{/if}
		<div class={cx("flex items-center", compact ? "gap-2 px-2 py-1.5" : "gap-2.5 px-2.5 py-2")}>
			<span class={cx("grid flex-none place-items-center rounded-control bg-surface-hover text-fg-muted", compact ? "h-6 w-6" : "h-7 w-7")}>
				<Icon name={ICON[kind]} size={16} />
			</span>
			<span class="flex min-w-0 flex-1 flex-col gap-px">
				<span class={cx("truncate font-medium", missing ? "text-fg-muted" : "text-fg", compact ? "text-small" : "text-body")}>{title}</span>
				{#if facts}<span class={cx("truncate text-small", missing ? "text-danger-text" : "text-fg-muted")}>{facts}</span>{/if}
			</span>
			{#if onopen && !missing}<Icon name="expand" size={16} class="flex-none text-fg-muted" />{/if}
		</div>
	</div>
{/if}
