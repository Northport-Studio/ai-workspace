<script lang="ts">
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";
	import type { LinkedBlockKind } from "./ContainerBox.svelte";

	interface Props {
		x: number;
		y: number;
		kind: LinkedBlockKind;
		title: string;
		/** Second line: note text, file path, url, item count. */
		sub: string;
		/** Changed only in this container; shows `LOCAL EDIT`. */
		edited: boolean;
		selected: boolean;
		/** Title and text become inputs. */
		editable?: boolean;
		ontitle?: (value: string) => void;
		onsub?: (value: string) => void;
		onpointerdown?: (event: PointerEvent) => void;
	}

	let { x, y, kind, title, sub, edited, selected, editable = false, ontitle, onsub, onpointerdown }: Props = $props();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"absolute box-border flex w-[220px] cursor-grab flex-col gap-[4px] rounded-[11px] border px-[12px] py-[10px] leading-[normal]",
		kind === "note" ? "border-transparent bg-paper text-ink" : "border-line-soft bg-hover text-fg-2",
		selected ? "shadow-card-selected" : "shadow-card",
	)}
	style="left:{x}px;top:{y}px"
	{onpointerdown}
>
	<div class="flex items-center gap-[6px]">
		<span class="min-w-0 flex-1 font-mono text-[9.5px] opacity-70">{kind === "context" ? "GROUP" : kind.toUpperCase()} · LINKED</span>
		{#if edited}<Badge tone="amber" size="xs" class="py-[1px]!">LOCAL EDIT</Badge>{/if}
	</div>
	{#if editable}
		<input
			data-nodrag="1"
			value={title}
			aria-label="Title"
			class="min-w-0 border-none bg-transparent p-0 text-[12.5px] font-semibold text-inherit outline-none"
			oninput={(e) => ontitle?.(e.currentTarget.value)}
		/>
		<textarea
			data-nodrag="1"
			value={sub}
			rows="2"
			aria-label="Text"
			class="min-w-0 resize-none border-none bg-transparent p-0 text-[11.5px] leading-[1.4] text-inherit opacity-85 outline-none"
			oninput={(e) => onsub?.(e.currentTarget.value)}
		></textarea>
	{:else}
		<span class="break-words text-[12.5px] font-semibold">{title}</span>
		<span class="line-clamp-2 min-h-[32px] break-words text-[11.5px] leading-[1.4] opacity-85">{sub}</span>
	{/if}
</div>
