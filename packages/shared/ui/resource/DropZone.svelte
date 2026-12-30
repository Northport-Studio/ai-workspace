<script lang="ts">
	/*
	 * The one look of a drop target: says what a drop will do, or why it will not take it. It wraps what it is on, or
	 * stands alone with a hint. Reads the one drag payload and hands over items; what they do is the caller's. The
	 * only state is whether a drag is over it.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import { dragCarries, readDrop, type DragItem } from "../dnd/item.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** What a drop does: "Drop to attach to this chat". */
		label: string;
		/** Why it will not take this drag; set, a drop does nothing. */
		refusal?: string | null;
		/** The line shown at rest when it stands alone. */
		hint?: string;
		icon?: IconName;
		disabled?: boolean;
		/** Laid over what it is on rather than around it (the drag layer): what is under it shows through unless it is small. */
		overlay?: "light" | "solid";
		/** Draws it as if a drag were over it (the catalog, a screenshot). */
		over?: boolean;
		ondropitems?: (items: DragItem[], event: DragEvent) => void;
		class?: string;
		children?: Snippet;
	}

	let { label, refusal = null, hint, icon = "paperclip", disabled = false, over = false, overlay, ondropitems, class: klass = "", children }: Props = $props();

	let depth = $state(0);
	const hovering = $derived(!disabled && (over || depth > 0));
	const refused = $derived(hovering && !!refusal);

	function dragenter(event: DragEvent) {
		if (disabled || !dragCarries(event.dataTransfer?.types as readonly string[] | undefined)) return;
		depth += 1;
	}
	function dragleave() {
		if (depth > 0) depth -= 1;
	}
	function dragover(event: DragEvent) {
		if (disabled || !dragCarries(event.dataTransfer?.types as readonly string[] | undefined)) return;
		// Refusing is not preventing the default: the browser then shows the drag as not allowed.
		if (refusal) {
			if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
			return;
		}
		event.preventDefault();
	}
	function drop(event: DragEvent) {
		depth = 0;
		if (disabled || refusal) return;
		event.preventDefault();
		event.stopPropagation();
		const items = readDrop(event.dataTransfer);
		if (items.length) ondropitems?.(items, event);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"flex min-w-0 flex-col gap-2 rounded-(--r-3) transition-colors duration-150",
		overlay === "light" && hovering && "bg-transparent!",
		refused ? "border-2 border-dashed border-danger bg-danger-bg p-2" : hovering ? "border-2 border-dashed border-accent-text bg-accent-subtle p-2" : children ? "border-2 border-transparent p-2" : "border-2 border-dashed border-line-strong p-2",
		klass,
	)}
	data-drop-zone={refused ? "refused" : hovering ? "over" : "idle"}
	ondragenter={dragenter}
	ondragleave={dragleave}
	ondragover={dragover}
	ondrop={drop}
	ondragend={() => (depth = 0)}
>
	{#if hovering}
		<div role="status" class={cx("flex items-center gap-2 text-(length:--text-sm)/(--lh) font-medium", overlay === "light" && "self-start rounded-(--r-2) px-2 py-1 shadow-overlay", overlay === "light" && (refused ? "bg-danger-bg" : "bg-accent-subtle"), refused ? "text-danger-text" : "text-fg")}>
			<Icon name={refused ? "ban" : icon} size={16} class="flex-none" />
			<span class="min-w-0">{refused ? refusal : label}</span>
		</div>
	{:else if !children && hint}
		<span class="text-center text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>
	{/if}
	{#if children}{@render children()}{/if}
</div>
