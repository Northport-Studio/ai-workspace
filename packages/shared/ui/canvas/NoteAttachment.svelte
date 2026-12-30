<script lang="ts">
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** An image shows itself; a file and a link show as a row with a name. */
		kind: "image" | "file" | "link";
		/** File name or link title. */
		title: string;
		/** Image address. Without it, or when it does not load, the image shows as a row too. */
		src?: string;
		/** Second line: size and type of a file, the address of a link. */
		meta?: string;
		/** Smaller, for notes on the canvas. */
		compact?: boolean;
	}

	let { kind, title, src, meta, compact = false }: Props = $props();

	/** The address that failed to load, so a new address gets its own try. */
	let failed = $state<string | null>(null);
	const picture = $derived(kind === "image" && !!src && failed !== src);
</script>

<!-- An attachment inside a note: on paper, as one block among the note's text. -->
{#if picture}
	<img
		{src}
		alt={title}
		title={title}
		draggable="false"
		class={cx("block max-w-full select-none rounded-(--r-3) bg-(--hover)", compact ? "max-h-[200px]" : "max-h-[460px]")}
		onerror={() => (failed = src ?? null)}
	/>
{:else}
	<div class={cx("flex items-center rounded-(--r-3) border border-line bg-(--panel)", compact ? "gap-2 px-2 py-1.5" : "gap-2.5 px-2.5 py-2")}>
		<span class={cx("grid flex-none place-items-center rounded-(--r-2) bg-(--hover) text-(--text-2)", compact ? "h-6 w-6" : "h-7 w-7")}>
			<Icon name={kind} size={16} />
		</span>
		<span class="flex min-w-0 flex-1 flex-col gap-px">
			<span class={cx("truncate font-medium text-fg", compact ? "text-(length:--text-sm)/(--lh)" : "text-(length:--text-md)/(--lh)")}>{title}</span>
			{#if meta}<span class={cx("truncate text-(length:--text-sm)/(--lh) text-(--text-2)", kind === "link" && "font-mono")}>{meta}</span>{/if}
		</span>
	</div>
{/if}
