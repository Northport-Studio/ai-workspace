<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** A block shown small: inside a group, or on a project's card. */
	export interface BlockTileItem {
		id: string;
		kind: "note" | "image" | "link" | "file" | "repo" | "code" | "group";
		title: string;
		/** Notes: the lines after the title, one per line. */
		text?: string;
		/** Images: address of the picture, shown as a thumbnail. */
		src?: string;
		/** One line under the title: a file's size and type, a link's host, a code block's path, a repo's branch, what a group holds. */
		meta?: string;
		/** It is being dragged out of the box right now. */
		lifted?: boolean;
		/** On a project's card: the block was linked in from the workspace. */
		linked?: boolean;
	}

	const ICON: Record<Exclude<BlockTileItem["kind"], "note" | "image">, IconName> = { link: "link", file: "file", repo: "repo", code: "code", group: "folder" };
	const LABEL: Record<Exclude<BlockTileItem["kind"], "note" | "image">, string> = { link: "Link", file: "File", repo: "Repository", code: "File, read-only", group: "Group" };
	/** Meta that is a path or a branch, shown in mono. */
	const MONO_META = new Set<BlockTileItem["kind"]>(["repo", "code"]);
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		item: BlockTileItem;
		/** The tile can be picked up (the canvas does the dragging). */
		grab?: boolean;
		/** Makes the tile a button. */
		onclick?: () => void;
		/** Fills the box around it (a group's mini canvas sizes each tile) instead of sizing itself. */
		fill?: boolean;
		/** Data attributes the canvas finds the tile by. */
		[key: `data-${string}`]: string | undefined;
	}

	let { item, grab = false, onclick, fill = false, ...rest }: Props = $props();

	const tile = $derived(
		cx(
			"relative flex min-h-[54px] min-w-0 flex-col justify-start overflow-hidden rounded-(--r-3) border border-line bg-(--panel) p-2 text-left text-(length:--text-sm)/(--lh) text-fg transition-[opacity,border-color] duration-150",
			item.kind === "image" && "p-[5px]!",
			fill && "h-full w-full min-h-0!",
			item.lifted && "opacity-35",
			grab && "cursor-grab",
		),
	);
</script>

<!-- One block-level wrapper inside the tile: a button centres what it holds, and clamped lines need block layout around them. -->
{#snippet content()}
	<span class="block w-full min-w-0">
		{#if item.kind === "note"}
			<b class={cx("line-clamp-2 break-words text-(length:--text-sm)/(--lh) font-semibold", item.linked && "pr-5")}>{item.title}</b>
			{#if item.text}<span class="mt-[3px] line-clamp-3 whitespace-pre-line break-words text-(--text-2)">{item.text}</span>{/if}
		{:else if item.kind === "image"}
			<span class={cx("block h-[58px] w-full overflow-hidden rounded-(--r-2)", !item.src && "placeholder-stripes")}>
				{#if item.src}<img src={item.src} alt={item.title} draggable="false" loading="lazy" class="h-full w-full select-none object-cover" />{/if}
			</span>
			<span class="mt-1 block truncate px-1 text-(length:--text-sm)/(--lh) text-(--text-2)">{item.title}</span>
		{:else}
			<span class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
				<Icon name={ICON[item.kind]} size={14} class="flex-none" />{LABEL[item.kind]}
			</span>
			<b class="mt-[3px] line-clamp-2 break-words text-(length:--text-sm)/(--lh) font-semibold text-fg">{item.title}</b>
			{#if item.meta}<span class={cx("mt-[3px] block truncate text-(length:--text-sm)/(--lh) text-(--text-2)", MONO_META.has(item.kind) && "font-mono")}>{item.meta}</span>{/if}
		{/if}
	</span>
	{#if item.linked}
		<!-- Over the corner, whatever the tile shows: this block came from the workspace canvas. -->
		<span class="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-(--r-2) border border-line bg-(--panel) text-(--text-2)" title="Linked from the workspace" data-linked>
			<Icon name="link" size={12} />
			<span class="sr-only">Linked from the workspace</span>
		</span>
	{/if}
{/snippet}

{#if onclick}
	<button type="button" {...rest} class={cx(tile, "hover:border-line-strong hover:bg-(--hover)")} onclick={() => onclick()}>{@render content()}</button>
{:else}
	<div {...rest} class={tile}>{@render content()}</div>
{/if}
