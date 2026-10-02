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
		class={cx("block max-w-full select-none rounded-[8px] bg-paper-fill", compact ? "max-h-[200px]" : "max-h-[460px]")}
		onerror={() => (failed = src ?? null)}
	/>
{:else}
	<div class={cx("flex items-center rounded-[9px] border border-paper-line-3 bg-paper-white leading-[normal]", compact ? "gap-[8px] px-[8px] py-[6px]" : "gap-[10px] px-[10px] py-[8px]")}>
		<span class={cx("grid flex-none place-items-center rounded-[6px] bg-paper-fill text-ink-4", compact ? "h-[24px] w-[24px]" : "h-[28px] w-[28px]")}>
			<Icon name={kind} size={compact ? 13 : 15} />
		</span>
		<span class="flex min-w-0 flex-1 flex-col gap-[1px]">
			<span class={cx("truncate font-medium text-ink", compact ? "text-[12.5px]" : "text-[13.5px]")}>{title}</span>
			{#if meta}<span class="truncate font-mono text-[10.5px] text-ink-5">{meta}</span>{/if}
		</span>
	</div>
{/if}
