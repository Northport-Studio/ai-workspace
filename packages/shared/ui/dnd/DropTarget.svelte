<script lang="ts">
	/*
	 * Pane's DropTarget (F49, `.p-drop`): a region that takes dragged things. Its look comes from `state` (idle, armed
	 * while anything is dragged, over, reject), which the page's drag state gives (`dropStateOf`). With `kind` and
	 * `target` it is a zone of a registered target (`registerDropTarget`) the shell's drag layer finds under the
	 * pointer; with `onDrop` it takes the drop itself (the items whose type is in `accept`). Keyboard drops go through a
	 * "Move to" or "Link to…" menu, not here.
	 */
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { baseType, dragKinds, readDrop, type DragItem } from "./item.ts";
	import { dropZoneAttrs, type DropState } from "./zones.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "ondrop"> {
		label: string;
		/** Item types it takes (`file`, `item`, `doc`); empty takes every item. */
		accept?: readonly string[];
		state?: DropState;
		/** The words on the hint (default "Drop on <label>"); a refusal while `reject`. */
		hint?: string;
		hintIcon?: IconName;
		/** What the drop does ("Attach to", "Move to"): the hint's first words, and the drag layer's (`data-drop-verb`). */
		verb?: string;
		/** Where the hint sits. */
		hintAt?: "bottom" | "top" | "mid";
		/** A registered target's kind and which one: the drag layer's zone. */
		kind?: string;
		target?: string;
		/** Takes the drop itself. */
		onDrop?: (items: DragItem[]) => void;
		/** The `.p-dropzone` box with these words when there is nothing inside. */
		empty?: string;
		children?: Snippet;
		class?: string;
	}

	let { label, accept = [], state = "idle", hint, hintIcon, hintAt = "bottom", verb, kind, target, onDrop, empty, children, class: klass = "", ...rest }: Props = $props();

	const zone = $derived(kind && target ? dropZoneAttrs(kind, target, label, verb) : { "data-drop": label, ...(verb ? { "data-drop-verb": verb } : {}) });
	const takes = (item: DragItem) => !accept.length || accept.includes(baseType(item.type)) || accept.includes(item.type);

	function dragover(event: DragEvent) {
		if (!onDrop || !dragKinds(event.dataTransfer ? [...event.dataTransfer.types] : []).items) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = state === "reject" ? "none" : "link";
	}

	function drop(event: DragEvent) {
		if (!onDrop) return;
		event.preventDefault();
		if (state === "reject") return;
		const items = readDrop(event.dataTransfer).filter(takes);
		if (items.length) onDrop(items);
	}
</script>

<div
	{...rest}
	{...zone}
	class={cx("p-drop", state === "armed" && "is-armed", state === "over" && "is-over", state === "reject" && "is-reject", klass)}
	ondragover={dragover}
	ondrop={drop}
>
	{#if children}{@render children()}{:else if empty}<div class="p-dropzone"><Icon name="link" class="p-i" />{empty}</div>{/if}
	<span class={cx("p-drop-hint", hintAt !== "bottom" && hintAt)} aria-hidden={state !== "over" && state !== "reject"}>
		<Icon name={hintIcon ?? (state === "reject" ? "ban" : "link")} class="p-i" />{hint ?? `${verb ?? "Drop on"} ${label}`}
	</span>
</div>
