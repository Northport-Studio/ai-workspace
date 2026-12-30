<script lang="ts" module>
	/** What a row stands for: tints its icon in that kind's colour (`--o-<type>`). */
	export type RowTint = "issue" | "doc" | "file" | "message" | "prototype" | "person" | "run" | "test" | "canvas" | "flow" | "app" | "photo";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { getListContext } from "./list-context.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "draggable" | "children"> {
		/** The row's id: `data-id`, which the selection model and its scrolling read. */
		id?: string;
		title?: string;
		/** A second line under the title; the row grows to 44px. */
		sub?: string;
		icon?: IconName;
		tint?: RowTint;
		/** Quiet text at the end: a time, a size, a count. */
		meta?: string;
		selected?: boolean;
		/** Draw the list's solid selection (the list has focus). */
		focused?: boolean;
		/** Shows a checkbox, checked or not; undefined shows none. */
		checked?: boolean;
		/** Two or three lines (a message, a mail): the body goes in `children`. */
		multi?: boolean;
		/** Bold title and the unread dot (with `multi`). */
		unread?: boolean;
		disabled?: boolean;
		/** A destructive row: the danger colour. */
		danger?: boolean;
		draggable?: boolean;
		/** The design system's state sheets: draw hover without the pointer. */
		show?: "hover";
		onpress?: (event: MouseEvent) => void;
		oncheck?: (checked: boolean) => void;
		/** Before the icon: an avatar, a status. */
		lead?: Snippet;
		/** After the meta: badges, row actions. */
		trailing?: Snippet;
		/** Replaces the title and sub. */
		children?: Snippet;
	}

	let {
		id,
		title,
		sub,
		icon,
		tint,
		meta,
		selected = false,
		focused = false,
		checked,
		multi = false,
		unread = false,
		disabled = false,
		danger = false,
		draggable = false,
		show,
		onpress,
		oncheck,
		lead,
		trailing,
		children,
		class: cls,
		...rest
	}: Props = $props();

	// A focused row makes its list draw the solid selection.
	const list = getListContext();
	$effect(() => {
		if (!focused || !list) return;
		list.forced++;
		return () => {
			list.forced--;
		};
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events (the List handles the keys) -->
<div
	{...rest}
	class={["p-row", { multi, tall: !!sub && !children && !multi, unread, danger, "is-selected": selected, "is-checked": checked, "is-disabled": disabled, "is-hover": show === "hover" }, cls]}
	role="option"
	aria-selected={selected}
	aria-disabled={disabled || undefined}
	tabindex="-1"
	data-id={id}
	draggable={draggable || undefined}
	onclick={disabled ? undefined : onpress}
>
	{#if multi}<span class="p-unread"></span>{/if}
	{#if checked !== undefined}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<label class="p-check" onclick={(e) => e.stopPropagation()}>
			<input type="checkbox" {checked} {disabled} aria-label="Select {title ?? 'row'}" onchange={(e) => oncheck?.(e.currentTarget.checked)} /><span class="p-box"></span>
		</label>
	{/if}
	{@render lead?.()}
	{#if icon}<Icon name={icon} class={tint ? `p-i o-${tint}` : "p-i"} />{/if}
	{#if children}
		{@render children()}
	{:else if sub}
		<div class="p-row-main"><span class="p-row-title">{title}</span><span class="p-row-sub">{sub}</span></div>
	{:else}
		<span class="p-row-title">{title}</span>
	{/if}
	{#if meta}<span class="p-row-meta">{meta}</span>{/if}
	{@render trailing?.()}
</div>
