<script lang="ts">
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";
	import type { IconName } from "../icons.ts";

	/**
	 * One row of a picker's list: a box, the icon, the name with its kind as a tag right after it, and where it is.
	 * A picked row is tinted; a row already in (`taken`) is flat and quiet, with a check instead of the box and the
	 * taken label as a tag. `button` makes the whole row the control; `checkbox` puts a checkbox in the row (the row
	 * still toggles on a click), for rows that are also dragged.
	 */
	interface Props {
		title: string;
		kind: string;
		/** Drawn before the name; a kind's own icon. */
		icon?: IconName;
		/** Drawn in the kind's tag. */
		kindIcon?: IconName;
		where?: string;
		picked: boolean;
		/** Already in, and what to say on it ("In project"): the row cannot be picked. */
		taken?: string;
		mode?: "button" | "checkbox";
		draggable?: boolean;
		ondragstart?: (event: DragEvent) => void;
		ontoggle: () => void;
		[data: `data-${string}`]: string | number | boolean | undefined;
	}

	let { title, kind, icon, kindIcon, where, picked, taken, mode = "button", draggable, ondragstart, ontoggle, ...rest }: Props = $props();
	const tone = $derived(taken ? "cursor-default bg-bg-subtle text-fg-muted" : picked ? "cursor-pointer bg-accent-subtle hover:bg-accent-subtle" : "cursor-pointer bg-transparent hover:bg-surface-hover");
	const ROW = "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-control border-none px-2 text-left text-body text-fg";
</script>

{#snippet body()}
	{#if icon}<Icon name={icon} size={16} class="flex-none text-fg-muted" />{/if}
	<span class="flex min-w-0 flex-1 items-center gap-2">
		<span class="min-w-0 truncate">{title}</span>
		<Tag class="gap-1">{#if kindIcon}<Icon name={kindIcon} size={14} />{/if}{kind}</Tag>
		{#if taken}<span class="inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-control bg-surface-active px-2 text-small text-fg" data-picker-taken><Icon name="check-circle" size={14} class="flex-none text-ok-text" />{taken}</span>{/if}
		{#if where}<span class="min-w-0 truncate text-small text-fg-muted max-sm:hidden">{where}</span>{/if}
	</span>
{/snippet}

{#if mode === "button"}
	<button type="button" {...rest} class={cx(ROW, tone)} aria-pressed={taken ? undefined : picked} aria-disabled={taken ? true : undefined} aria-label="{title}{taken ? `, ${taken.toLowerCase()}` : ''}" {draggable} {ondragstart} onclick={() => !taken && ontoggle()}>
		{#if taken}
			<Icon name="check-circle" size={16} class="flex-none text-fg-muted" />
		{:else}
			<span class={cx("box-border inline-grid size-4 flex-none place-items-center rounded-control border-[1.5px]", picked ? "border-accent-text bg-accent-text text-bg" : "border-gray-9 bg-surface")} aria-hidden="true">
				{#if picked}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M20 6 9 17l-5-5" /></svg>{/if}
			</span>
		{/if}
		{@render body()}
	</button>
{:else}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div {...rest} role="listitem" class={cx(ROW, tone)} {draggable} {ondragstart} onclick={(event) => !taken && !(event.target as Element).closest("[role='checkbox']") && ontoggle()}>
		{#if taken}<Icon name="check-circle" size={16} class="flex-none text-fg-muted" label={taken} />{:else}<Checkbox checked={picked} label={title} onchange={() => ontoggle()} />{/if}
		{@render body()}
	</div>
{/if}
