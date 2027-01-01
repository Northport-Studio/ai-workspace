<script lang="ts">
	/*
	 * A reference as a row: the sidebar, Resources, a project's sections, a picker, a settings nav. Draggable and openable
	 * by what its kind says; without a `ref` it is a plain row that draws what it is given and cannot be dragged.
	 * `variant` is where it sits: `row` a list or tree, `section` a section of a project's page (one thing to press at its
	 * right end), `card` a framed row on a page, `pick` a choice in a picker, `nav` a settings menu entry.
	 */
	import type { Snippet } from "svelte";
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import type { EntityKind, EntityRef } from "../../src/entity/index.ts";
	import DragIcon from "./DragIcon.svelte";
	import { activateOnKey, resourceItem, resourceView, startResourceDrag } from "./view.ts";

	interface Props {
		ref?: EntityRef;
		variant?: "row" | "section" | "card" | "pick" | "nav";
		/** What it is called here; else the ref's own label. */
		label?: string;
		/** A second line: "3 repos, crew of 3 working". */
		meta?: string;
		metaMono?: boolean;
		/** Quiet texts at the right: "On Dev, tab Context". `pick` shows the first, as where it is. */
		aside?: string[];
		/** Instead of the kind's icon. */
		icon?: IconName;
		/** A word in a small tag after the name: "Note", a repository's branch. */
		tag?: string;
		tagIcon?: IconName;
		/** The name is a path, a repository or a file name. */
		mono?: boolean;
		/** Left out or gone: the name is quieter. */
		muted?: boolean;
		/** Nesting in a tree: 16px each (28px in a section). */
		depth?: number;
		/** The chosen row of a list (a filled tile). */
		selected?: boolean;
		/** The place you are, in navigation (the lichen fill). */
		current?: boolean;
		/** Drawn in place of the kind's icon, with its word as the name. */
		status?: { label: string; tone?: StatusTone };
		/** With `ontoggle`, on a kind that can unfold: the chevron's state. In a section the whole title folds. */
		expanded?: boolean;
		/** Makes the row a link. */
		href?: string;
		/** Repository directory name, kept on the drag for doc references. */
		slug?: string;
		/** `pick`: ticked. */
		picked?: boolean;
		/** `pick`: already in, and what to say on it ("In project"): it cannot be picked. */
		taken?: string;
		/** `pick`: the whole row is the control (`button`), or it holds a checkbox because it is also dragged. */
		pickMode?: "button" | "checkbox";
		/** `pick`: dragging it is the caller's own. */
		pickDrag?: boolean;
		ondragstart?: (event: DragEvent) => void;
		onopen?: (ref: EntityRef) => void;
		ontoggle?: (ref: EntityRef) => void;
		/** A count, a +12, a row menu, a section's one action. */
		trailing?: Snippet;
		/** Under the row's first line: a closed project's Reopen and Delete, a card's model chips. */
		below?: Snippet;
		data?: Record<string, string | undefined>;
		class?: string;
		[attr: `data-${string}`]: unknown;
	}

	let { ref, variant = "row", label, meta, metaMono = false, aside = [], icon, tag, tagIcon, mono: monoName, muted = false, depth = 0, selected = false, current = false, status, expanded, href, slug, picked = false, taken, pickMode = "button", pickDrag, ondragstart, onopen, ontoggle, trailing, below, data = {}, class: klass = "", ...rest }: Props = $props();

	const target = $derived<EntityRef>(ref ?? { kind: "plain" as EntityKind, id: label ?? "", label });
	const view = $derived(resourceView(target, label));
	const name = $derived(view.label);
	const mono = $derived(monoName ?? view.mono);
	const canDrag = $derived(!!ref && view.draggable);
	const canOpen = $derived((!ref || view.openable) && (!!href || !!onopen));
	const canToggle = $derived(view.expandable && !!ontoggle);
	const folds = $derived(expanded !== undefined);
	const onfold = $derived(ontoggle ? () => ontoggle(target) : undefined);
	const opened = $derived(folds ? onfold : onopen ? () => onopen(target) : undefined);
	const pickTone = $derived(taken ? "cursor-default bg-bg-subtle text-(--text-2)" : picked ? "cursor-pointer bg-accent-subtle hover:bg-accent-subtle" : "cursor-pointer bg-transparent hover:bg-(--hover)");
	const PICK_ROW = "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-(--r-2) border-none px-2 text-left text-(length:--text-md)/(--lh) text-fg";
	const NAV_ROW = "flex min-h-9 w-full items-center gap-2.5 rounded-(--r-2) px-2.5 py-1.5 text-left text-(length:--text-md)/(--lh) transition-colors duration-150";
</script>

{#if variant === "nav"}
	<svelte:element this={href ? "a" : "button"} {...rest} type={href ? undefined : "button"} {href} class={cx(NAV_ROW, current ? "bg-(--press) font-medium text-fg" : "text-(--text-2) hover:bg-(--hover) hover:text-fg", klass)} aria-current={current ? "page" : undefined} onclick={() => onopen?.(target)}>
		<span class="min-w-0 flex-1 truncate">{name}</span>
		{#if trailing}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{@render trailing()}</span>{/if}
	</svelte:element>
{:else if variant === "card"}
	<div {...rest} class={cx("flex flex-wrap items-center gap-[16px] p-card px-[17px] py-[15px]", klass)}>
		<div class="flex min-w-[180px] flex-1 flex-col gap-[4px]">
			<span class="truncate text-(length:--text-md)/(--lh) font-medium text-fg" title={name}>{name}</span>
			{#if meta}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{meta}</span>{/if}
			{@render below?.()}
		</div>
		{#if trailing}<div class="flex flex-none flex-wrap items-center gap-[8px]">{@render trailing()}</div>{/if}
	</div>
{:else if variant === "pick"}
	{#snippet pickBody()}
		{#if icon}<Icon name={icon} size={16} class="flex-none text-(--text-2)" />{/if}
		<span class="flex min-w-0 flex-1 items-center gap-2">
			<span class="min-w-0 truncate">{name}</span>
			<Tag class="gap-1">{#if tagIcon}<Icon name={tagIcon} size={14} />{/if}{tag}</Tag>
			{#if taken}<span class="inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-(--r-2) bg-(--press) px-2 text-(length:--text-sm)/(--lh) text-fg" data-picker-taken><Icon name="circle-check" size={14} class="flex-none text-ok-text" />{taken}</span>{/if}
			{#if aside[0]}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden">{aside[0]}</span>{/if}
		</span>
	{/snippet}

	{#if pickMode === "button"}
		<button type="button" {...rest} class={cx(PICK_ROW, pickTone)} aria-pressed={taken ? undefined : picked} aria-disabled={taken ? true : undefined} aria-label="{name}{taken ? `, ${taken.toLowerCase()}` : ''}" draggable={pickDrag} ondragstart={ondragstart} onclick={() => !taken && ontoggle?.(target)}>
			{#if taken}
				<Icon name="circle-check" size={16} class="flex-none text-(--text-2)" />
			{:else}
				<span class={cx("box-border inline-grid size-4 flex-none place-items-center rounded-(--r-2) border-[1.5px]", picked ? "border-accent-text bg-accent-text text-bg" : "border-(--text-3) bg-(--panel)")} aria-hidden="true">
					{#if picked}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M20 6 9 17l-5-5" /></svg>{/if}
				</span>
			{/if}
			{@render pickBody()}
		</button>
	{:else}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<div {...rest} role="listitem" class={cx(PICK_ROW, pickTone)} draggable={pickDrag} ondragstart={ondragstart} onclick={(event) => !taken && !(event.target as Element).closest("[role='checkbox']") && ontoggle?.(target)}>
			{#if taken}<Icon name="circle-check" size={16} class="flex-none text-(--text-2)" label={taken} />{:else}<Checkbox checked={picked} label={name} onchange={() => ontoggle?.(target)} />{/if}
			{@render pickBody()}
		</div>
	{/if}
{:else if variant === "section"}
	<!-- One row of a section of a project's page: a worktree, a linked block. Not selectable: a row has at most one thing to press at its right end. -->
	<div class={["flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0 py-1.5 pr-3", meta ? "min-h-14" : "min-h-12"]} style="padding-left:{12 + depth * 28}px" data-project-row data-depth={depth} data-muted={muted ? "" : undefined} {...data} {...rest}>
		{#snippet sectionLead()}
			{#if folds}<Icon name={expanded ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-(--text-2)" />{/if}
			{#if tag && icon}
				<!-- Both: the picture shows, the word is what a screen reader says before the title. -->
				<Icon name={icon} size={16} class="flex-none text-(--text-2)" /><span class="sr-only" data-project-row-kind>{tag}</span>
			{:else if tag}
				<span class="flex-none rounded-(--r-2) border border-line bg-(--panel) px-2 py-0.5 text-(length:--text-sm)/(--lh) font-normal text-(--text-2)" data-project-row-kind>{tag}</span>
			{:else if icon}
				<Icon name={icon} size={16} class="flex-none text-(--text-2)" />
			{/if}
			<span class="flex min-w-0 flex-col text-left">
				<span class={["block min-w-0 truncate text-(length:--text-md)/(--lh) font-medium", mono && "font-mono", muted ? "text-(--text-2)" : "text-fg"]} title={name} data-project-row-title>{name}</span>
				{#if meta}<span class={["block min-w-0 truncate text-(length:--text-sm)/(--lh) font-normal text-(--text-2)", metaMono && "font-mono"]} data-project-row-sub>{meta}</span>{/if}
			</span>
		{/snippet}
		{#if folds || onopen}
			<button type="button" aria-expanded={folds ? expanded : undefined} class="-ml-1 flex min-h-9 min-w-0 shrink items-center gap-2 rounded-(--r-2) border-none bg-transparent px-1 text-left hover:bg-(--hover) max-sm:min-h-11 max-sm:min-w-[60%] max-sm:flex-1" data-project-row-open onclick={() => (folds ? onfold?.() : opened?.())}>
				{@render sectionLead()}
			</button>
		{:else}
			<span class="flex min-w-0 shrink items-center gap-2 max-sm:min-w-[60%] max-sm:flex-1">{@render sectionLead()}</span>
		{/if}
		<!-- On a phone the quiet texts drop to a line of their own under the title; what can be pressed stays at the right. -->
		<span class="flex min-w-0 flex-1 items-center justify-end gap-x-3 overflow-hidden text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:order-last max-sm:basis-full max-sm:flex-wrap max-sm:justify-start max-sm:pb-1" data-project-row-meta>
			{#each aside as text (text)}<span class="min-w-0 truncate">{text}</span>{/each}
		</span>
		{#if trailing}<span class="flex flex-none items-center gap-2 text-(length:--text-sm)/(--lh)" data-project-row-actions>{@render trailing()}</span>{/if}
	</div>
{:else}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		{...data}
		{...rest}
		class={cx(
			"group flex min-h-7 min-w-0 flex-wrap items-center gap-1 rounded-(--r-2) py-0.5 pr-1 text-(length:--text-sm)/(--lh) transition-colors duration-150",
			current ? "bg-accent text-accent-contrast" : selected ? "bg-(--press) text-fg" : "text-fg hover:bg-(--hover)",
			canDrag && "cursor-grab active:cursor-grabbing",
			klass,
		)}
		style="padding-left:{4 + depth * 16}px"
		draggable={canDrag}
		ondragstart={(event) => canDrag && startResourceDrag(event, target, view.label, slug)}
		data-resource={ref ? view.key : undefined}
		data-resource-item={canDrag ? JSON.stringify(resourceItem(target, view.label, slug)) : undefined}
		data-resource-kind={ref?.kind}
	>
		{#if canToggle}
			<button type="button" aria-label="{expanded ? 'Fold' : 'Unfold'} {view.label}" aria-expanded={!!expanded} draggable="false" class="inline-grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-(--r-2) hover:bg-(--press)" onclick={onfold}>
				<Icon name={expanded ? "chevron-down" : "chevron-right"} size={14} />
			</button>
		{:else}
			<span class="h-6 w-1 flex-none"></span>
		{/if}
		<svelte:element
			this={canOpen && href ? "a" : "span"}
			href={canOpen ? href : undefined}
			role={canOpen && !href ? "button" : undefined}
			tabindex={canOpen && !href ? 0 : undefined}
			aria-current={current ? "page" : undefined}
			class={cx("flex min-w-0 flex-1 items-center gap-2 rounded-(--r-2) no-underline", canOpen && "cursor-pointer")}
			onclick={canOpen && !href ? () => onopen?.(target) : undefined}
			onkeydown={canOpen && !href ? (event: KeyboardEvent) => activateOnKey(event, () => onopen?.(target)) : undefined}
		>
			{#if ref || icon || status}
				<DragIcon icon={icon ?? view.icon} size={16} draggable={canDrag}>
					{#if status}<Status label={status.label} tone={status.tone} variant="icon" class={current ? "text-accent-contrast!" : ""} />{:else}<Icon name={icon ?? view.icon} size={16} />{/if}
				</DragIcon>
			{/if}
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="flex min-w-0 items-center gap-2">
					<span class={cx("truncate", mono ? "font-mono" : "font-medium", muted && "text-(--text-2)")} title={name}>{name}</span>
					{#if tag}<Tag class="max-w-[160px] overflow-hidden text-ellipsis font-mono">{tag}</Tag>{/if}
				</span>
				{#if meta}<span class={cx("truncate font-normal", metaMono && "font-mono", current ? "text-accent-contrast" : "text-(--text-2)")}>{meta}</span>{/if}
			</span>
		</svelte:element>
		{#if trailing}<span class="flex flex-none items-center gap-1 text-(--text-2)">{@render trailing()}</span>{/if}
		{#if below}<div class="w-full" style="padding-left:12px">{@render below()}</div>{/if}
	</div>
{/if}
