<script lang="ts">
	/* A reference inline: in a message, a composer, an attachment list. Draggable and openable by what its kind says. */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import type { EntityRef } from "../../src/entity/index.ts";
	import DragIcon from "./DragIcon.svelte";
	import { activateOnKey, resourceItem, resourceView, startResourceDrag } from "./view.ts";

	interface Props {
		ref: EntityRef;
		/** What it is called here; else the ref's own label. */
		label?: string;
		/** `md` 28px, in text and lists; `sm` 24px, in dense rows. */
		size?: "sm" | "md";
		/** Shows a remove button; `onremove` is what it calls. */
		removable?: boolean;
		/** `changed` since it was attached, `missing` from where it was, `loading` while it is read. */
		state?: "default" | "changed" | "missing" | "loading";
		/** Repository directory name, kept on the drag for doc references. */
		slug?: string;
		onopen?: (ref: EntityRef) => void;
		onremove?: (ref: EntityRef) => void;
		class?: string;
	}

	let { ref, label, size = "md", removable = false, state = "default", slug, onopen, onremove, class: klass = "" }: Props = $props();

	const view = $derived(resourceView(ref, label));
	const canOpen = $derived(!!onopen && view.openable && state !== "missing");
	const WORD = { default: "", loading: "", changed: "Changed", missing: "Missing" };
	const word = $derived(WORD[state]);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
	class={cx(
		"group inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-control border bg-surface align-middle text-small font-medium transition-colors duration-150",
		size === "sm" ? "h-6 pl-1.5 pr-1.5" : "h-7 pl-2 pr-2",
		state === "changed" ? "border-warn" : state === "missing" ? "border-danger" : "border-line-strong",
		view.draggable && "cursor-grab hover:bg-surface-hover active:cursor-grabbing",
		klass,
	)}
	draggable={view.draggable}
	tabindex={view.draggable && !canOpen ? 0 : undefined}
	aria-keyshortcuts={view.draggable ? "Alt+A" : undefined}
	ondragstart={(event) => view.draggable && startResourceDrag(event, ref, view.label, slug)}
	data-resource={view.key}
	data-resource-item={view.draggable ? JSON.stringify(resourceItem(ref, view.label, slug)) : undefined}
	data-resource-kind={ref.kind}
	data-tip={word ? `${view.kindLabel}, ${word.toLowerCase()}` : view.kindLabel}
>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<span
		role={canOpen ? "button" : undefined}
		tabindex={canOpen ? 0 : undefined}
		class={cx("inline-flex min-w-0 items-center gap-1.5 rounded-control", canOpen && "cursor-pointer hover:underline", state === "missing" && "text-danger-text")}
		onclick={canOpen ? () => onopen?.(ref) : undefined}
		onkeydown={canOpen ? (event) => activateOnKey(event, () => onopen?.(ref)) : undefined}
	>
		<DragIcon icon={view.icon} draggable={view.draggable}>
			{#if state === "loading"}<Spinner size={14} />{:else}<Icon name={view.icon} size={14} />{/if}
		</DragIcon>
		<span class={cx("min-w-0 truncate", view.mono && "font-mono font-normal")}>{view.label}</span>
		{#if word}<span class={state === "changed" ? "flex-none text-warn-text" : "flex-none text-danger-text"}>{word}</span>{/if}
	</span>
	{#if removable}
		<button type="button" aria-label="Remove {view.label}" data-tip="Remove" draggable="false" class="-mr-0.5 inline-grid h-5 w-5 flex-none cursor-pointer place-items-center rounded-control text-fg-muted transition-colors duration-150 hover:bg-surface-active hover:text-fg" onclick={() => onremove?.(ref)}>
			<Icon name="close" size={14} />
		</button>
	{/if}
</span>
