<script lang="ts" module>
	/** What a reference points at, for its icon. */
	export type ReferenceCardKind = "image" | "file" | "link" | "note" | "context" | "code" | "repo" | "block";

	const ICON = { image: "image", file: "file", link: "link", note: "note", context: "folder", code: "terminal", repo: "github", block: "note" } as const;
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		kind: ReferenceCardKind;
		/** What the thing is called now. */
		title: string;
		/** The kind in a word, as on the canvas: `NOTE`, `REPO`, `PDF`. */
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
	const facts = $derived([label, meta].filter(Boolean).join(" · "));
	const hint = $derived(missing ? `${title} · ${meta ?? "missing"}` : onopen ? `Open ${title}` : title);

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
			"inline-flex max-w-full items-center gap-[4px] rounded-[5px] px-[5px] align-baseline text-[0.92em] font-medium leading-[1.45] [overflow-wrap:anywhere]",
			missing ? "border border-dashed border-paper-line-3 text-ink-5 line-through decoration-ink-5/60" : "bg-paper-fill text-ink",
			onopen && !missing && "cursor-pointer hover:bg-paper-selected",
		)}
		onclick={onopen}
		onkeydown={key}
	>
		<Icon name={ICON[kind]} size={compact ? 11 : 12} class={cx("flex-none", missing ? "text-ink-5" : "text-ink-4")} />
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
			"flex flex-col overflow-hidden rounded-[9px] border leading-[normal]",
			missing ? "border-dashed border-paper-line-3 bg-transparent" : "border-paper-line-3 bg-paper-white",
			onopen && "cursor-pointer hover:border-paper-check",
		)}
		onclick={onopen}
		onkeydown={key}
	>
		{#if picture}
			<!-- At its own size, never blown up: a small picture stays small. -->
			<div class="flex justify-center border-b border-paper-line bg-paper-fill">
				<img {src} alt={title} draggable="false" class={cx("block max-w-full select-none object-contain", compact ? "max-h-[160px]" : "max-h-[260px]")} onerror={() => (failed = src ?? null)} />
			</div>
		{/if}
		<div class={cx("flex items-center", compact ? "gap-[8px] px-[8px] py-[6px]" : "gap-[10px] px-[10px] py-[8px]")}>
			<span class={cx("grid flex-none place-items-center rounded-[6px] bg-paper-fill", missing ? "text-ink-5" : "text-ink-4", compact ? "h-[24px] w-[24px]" : "h-[28px] w-[28px]")}>
				<Icon name={ICON[kind]} size={compact ? 13 : 15} />
			</span>
			<span class="flex min-w-0 flex-1 flex-col gap-[1px]">
				<span class={cx("truncate font-medium", missing ? "text-ink-4" : "text-ink", compact ? "text-[12.5px]" : "text-[13.5px]")}>{title}</span>
				{#if facts}<span class={cx("truncate font-mono text-[10.5px]", missing ? "text-paper-red" : "text-ink-5")}>{facts}</span>{/if}
			</span>
			{#if onopen && !missing}<Icon name="expand" size={12} class="flex-none text-ink-5" />{/if}
		</div>
	</div>
{/if}
