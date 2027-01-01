<script lang="ts">
	/*
	 * A reference inline: in a message, a composer, an attachment list, a picker's foot. Draggable and openable by what
	 * its kind says. Without a `ref` it is a plain chip for something that is not a resource yet (a file on its way up).
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Spinner from "../Spinner.svelte";
	import type { EntityKind, EntityRef } from "../../src/entity/index.ts";
	import DragIcon from "./DragIcon.svelte";
	import { activateOnKey, resourceItem, resourceView, startResourceDrag } from "./view.ts";

	interface Props {
		ref?: EntityRef;
		/** What it is called here; else the ref's own label. */
		label?: string;
		/** `md` 28px, in text and lists; `sm` 24px, in dense rows. */
		size?: "sm" | "md";
		/** Shows a remove button; `onremove` is what it calls. */
		removable?: boolean;
		/** `changed` since it was attached, `missing` from where it was, `loading` while it is read, `failed` when it could not be added. */
		state?: "default" | "changed" | "missing" | "loading" | "failed";
		/** `accent`: the page the message is about. `linked`: attached from elsewhere and staying there. */
		tone?: "default" | "accent" | "linked";
		/** Instead of the kind's icon. */
		icon?: IconName;
		/** A picture's thumbnail, instead of any icon. */
		thumb?: string;
		/** Said after the name in a lighter tone, its kind or branch: "doc", "prototype", "main", "from Docs". */
		note?: string;
		/** Its details are open (a popover hangs from it): a fill with a strong edge, never the focus ring. */
		open?: boolean;
		/** Makes the name a link. */
		href?: string;
		/** The tooltip; else what kind it is. */
		title?: string;
		/** 0 to 1 while it uploads: a percentage and a bar. */
		progress?: number;
		/** With state `failed`: a Retry button. */
		onretry?: () => void;
		/** Repository directory name, kept on the drag for doc references. */
		slug?: string;
		onopen?: (ref: EntityRef) => void;
		onremove?: (ref: EntityRef) => void;
		/** Accessible name of the remove button. */
		removeLabel?: string;
		/** More inside the chip, before the remove button: a branch choice. */
		trailing?: Snippet;
		class?: string;
		[attr: `data-${string}`]: unknown;
	}

	let { ref, label, size = "md", removable = false, state = "default", tone = "default", icon, thumb, note, open = false, href, title, progress, onretry, slug, onopen, onremove, removeLabel, trailing, class: klass = "", ...rest }: Props = $props();

	/** A plain chip is a kind nobody registered: it draws, and does nothing else. */
	const target = $derived<EntityRef>(ref ?? { kind: "plain" as EntityKind, id: label ?? "", label });
	const view = $derived(resourceView(target, label));
	const canDrag = $derived(!!ref && view.draggable);
	const canOpen = $derived(!!onopen && view.openable && !!ref && state !== "missing");
	const WORD = { default: "", loading: "", failed: "", changed: "Changed", missing: "Missing" };
	const word = $derived(WORD[state]);
	const uploading = $derived(progress !== undefined && progress < 1 && state !== "failed");
	const percent = $derived(Math.round((progress ?? 0) * 100));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
	{...rest}
	class={cx(
		"group relative inline-flex max-w-full items-center gap-2 overflow-hidden whitespace-nowrap rounded-(--r-2) border align-middle text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150",
		size === "sm" ? "h-6 px-2" : cx("h-8 pl-2", removable || trailing || (state === "failed" && onretry) ? "pr-1" : "pr-2"),
		tone === "accent" ? "border-transparent bg-accent-subtle font-medium text-accent-text" : tone === "linked" ? "border-dashed border-info bg-info-bg" : state === "failed" ? "border-danger bg-danger-bg text-danger-text" : open ? "bg-(--press)" : "bg-bg-subtle",
		tone === "default" && state !== "failed" && (state === "changed" ? "border-warn" : state === "missing" ? "border-danger" : open ? "border-(--text-2)" : "border-(--text-3)"),
		canDrag && "cursor-grab hover:bg-(--hover) active:cursor-grabbing",
		klass,
	)}
	draggable={canDrag}
	tabindex={canDrag && !canOpen ? 0 : undefined}
	aria-keyshortcuts={canDrag ? "Alt+A" : undefined}
	ondragstart={(event) => canDrag && startResourceDrag(event, target, view.label, slug)}
	data-resource={ref ? view.key : undefined}
	data-resource-item={canDrag ? JSON.stringify(resourceItem(target, view.label, slug)) : undefined}
	data-resource-kind={ref?.kind}
	data-tip={title ? undefined : ref ? (word ? `${view.kindLabel}, ${word.toLowerCase()}` : view.kindLabel) : undefined}
	title={title}
>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<span
		role={canOpen ? "button" : undefined}
		tabindex={canOpen ? 0 : undefined}
		class={cx("inline-flex min-w-0 items-center gap-1.5 rounded-(--r-2)", canOpen && "cursor-pointer hover:underline", state === "missing" && "text-danger-text")}
		onclick={canOpen ? () => onopen?.(target) : undefined}
		onkeydown={canOpen ? (event) => activateOnKey(event, () => onopen?.(target)) : undefined}
	>
		{#if thumb}
			<img src={thumb} alt="" class="size-4 flex-none rounded-(--r-2) object-cover" />
		{:else if ref || icon}
			<DragIcon icon={icon ?? view.icon} draggable={canDrag}>
				{#if state === "loading"}<Spinner size={14} />{:else}<Icon name={state === "failed" ? "x-circle" : (icon ?? view.icon)} size={16} class={tone === "linked" ? "text-info-text" : ""} />{/if}
			</DragIcon>
		{/if}
		{#if href}<a class="min-w-0 truncate text-fg no-underline hover:underline" draggable="false" {href}>{view.label}</a>{:else}<span class={cx("min-w-0 truncate", view.mono && "font-mono font-normal")}>{view.label}</span>{/if}
		{#if note}<span class={cx("flex-none font-normal", state === "failed" ? "text-danger-text" : tone === "linked" ? "text-info-text" : "text-(--text-2)")} data-chip-kind>{note}</span>{/if}
		{#if word}<span class={state === "changed" ? "flex-none text-warn-text" : "flex-none text-danger-text"}>{word}</span>{/if}
		{#if uploading}<span class="flex-none font-normal tabular-nums text-(--text-2)">{percent}%</span>{/if}
	</span>
	{#if trailing}{@render trailing()}{/if}
	{#if state === "failed" && onretry}
		<button type="button" draggable="false" aria-label="Retry {view.label}" data-tip="Retry" class="inline-grid size-6 flex-none cursor-pointer place-items-center rounded-(--r-2) border-none bg-transparent text-current hover:bg-(--press)" data-attachment-retry onclick={onretry}><Icon name="refresh-cw" size={14} /></button>
	{/if}
	{#if removable}
		<button type="button" aria-label={removeLabel ?? `Remove ${view.label}`} data-tip="Remove" draggable="false" class="inline-grid size-6 flex-none cursor-pointer place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) transition-colors duration-150 hover:bg-(--press) hover:text-fg" onclick={() => onremove?.(target)}>
			<Icon name="x" size={14} />
		</button>
	{/if}
	{#if uploading}
		<span class="absolute bottom-0 left-0 h-[2px] bg-info" style="width:{percent}%" role="progressbar" aria-label="Uploading {view.label}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}></span>
	{/if}
</span>
