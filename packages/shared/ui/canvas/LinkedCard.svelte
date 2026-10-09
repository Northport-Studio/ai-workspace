<script lang="ts">
	import { cx } from "../cx.ts";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import type { LinkedBlockKind } from "./ContainerBox.svelte";

	interface Props {
		x: number;
		y: number;
		kind: LinkedBlockKind;
		title: string;
		/** Second line: note text, file path, url, item count. */
		sub: string;
		/** Changed only in this container; shows `Local edit`. */
		edited: boolean;
		selected: boolean;
		/** Title and text become inputs. */
		editable?: boolean;
		ontitle?: (value: string) => void;
		onsub?: (value: string) => void;
		onpointerdown?: (event: PointerEvent) => void;
	}

	let { x, y, kind, title, sub, edited, selected, editable = false, ontitle, onsub, onpointerdown }: Props = $props();

	const KIND: Record<LinkedBlockKind, string> = { note: "Note", image: "Image", link: "Link", file: "File", repo: "Repository", context: "Group", chatlog: "Chat log" };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"absolute box-border flex w-[220px] cursor-grab flex-col gap-1 rounded-panel border border-line bg-surface px-3 py-2.5 text-fg",
		selected ? "shadow-selected" : "",
	)}
	style="left:{x}px;top:{y}px"
	{onpointerdown}
>
	<div class="flex items-center gap-2">
		<Tag>{KIND[kind]}</Tag>
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted">Linked</span>
		{#if edited}<Status label="Local edit" tone="warn" />{/if}
	</div>
	{#if editable}
		<input
			data-nodrag="1"
			value={title}
			aria-label="Title"
			class="min-w-0 border-none bg-transparent p-0 text-body font-semibold text-inherit"
			oninput={(e) => ontitle?.(e.currentTarget.value)}
		/>
		<textarea
			data-nodrag="1"
			value={sub}
			rows="2"
			aria-label="Text"
			class="min-w-0 resize-none border-none bg-transparent p-0 text-small text-fg-muted"
			oninput={(e) => onsub?.(e.currentTarget.value)}
		></textarea>
	{:else}
		<span class="break-words text-body font-semibold">{title}</span>
		<span class="line-clamp-2 min-h-[32px] break-words text-small text-fg-muted">{sub}</span>
	{/if}
</div>
