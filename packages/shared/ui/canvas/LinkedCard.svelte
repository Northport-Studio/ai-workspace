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
		"absolute box-border flex w-[220px] cursor-grab flex-col gap-[4px] rounded-panel border px-[12px] py-[10px]",
		kind === "note" ? "border-transparent bg-surface text-fg" : "border-line bg-surface-hover text-fg",
		selected ? "shadow-selected" : "",
	)}
	style="left:{x}px;top:{y}px"
	{onpointerdown}
>
	<div class="flex items-center gap-[6px]">
		<span class="min-w-0 flex-1 font-mono text-small opacity-70">{kind === "context" ? "GROUP" : kind.toUpperCase()} · LINKED</span>
		{#if edited}<Badge tone="amber" size="xs" class="py-[1px]!">LOCAL EDIT</Badge>{/if}
	</div>
	{#if editable}
		<input
			data-nodrag="1"
			value={title}
			aria-label="Title"
			class="min-w-0 border-none bg-transparent p-0 text-small font-semibold text-inherit outline-none"
			oninput={(e) => ontitle?.(e.currentTarget.value)}
		/>
		<textarea
			data-nodrag="1"
			value={sub}
			rows="2"
			aria-label="Text"
			class="min-w-0 resize-none border-none bg-transparent p-0 text-small text-inherit opacity-85 outline-none"
			oninput={(e) => onsub?.(e.currentTarget.value)}
		></textarea>
	{:else}
		<span class="break-words text-small font-semibold">{title}</span>
		<span class="line-clamp-2 min-h-[32px] break-words text-small opacity-85">{sub}</span>
	{/if}
</div>
