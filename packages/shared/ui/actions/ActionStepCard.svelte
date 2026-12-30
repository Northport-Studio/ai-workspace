<script lang="ts">
	/*
	 * A step of a workflow (or an action's steps), numbered on a line down the left: its name and kind badge, what it is
	 * ("script · run.sh", "agent · commits since the last tag") and, as code chips, the repository it checks out, the
	 * tools, the files it reads, the files it writes (in the info colour) and the secrets it gets. With `trigger` it is the
	 * first card: what starts the workflow and its inputs, with a tag in place of the number. ⋯ and a right-click open the
	 * step's menu; the handle (`drag`) moves it, and the menu has Move up / Move down for the same.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import IconButton from "../IconButton.svelte";
	import DragHandle from "../resource/DragHandle.svelte";
	import ActionBadge, { type ActionBadgeKind } from "./ActionBadge.svelte";
	import CodeChip from "./CodeChip.svelte";

	interface Props {
		/** 1-based; left out on the trigger card. */
		number?: number;
		/** The trigger card's icon in place of the number. */
		icon?: IconName;
		title: string;
		/** At the right of the title: the kind badge… */
		badge?: { kind: ActionBadgeKind; label?: string };
		/** …or a few words ("or Run by hand"). */
		aside?: string;
		line?: string;
		/** Groups of chips: `{ label: "reads", items: ["steam/*.vdf"] }`; `writes` draws them in the info colour. */
		chips?: { label: string; items: string[]; writes?: boolean }[];
		/** The last card: no line under its number. */
		last?: boolean;
		selected?: boolean;
		drag?: Record<string, unknown>;
		menuOpen?: boolean;
		onmenu?: (anchor: HTMLElement, point?: { x: number; y: number }) => void;
		/** Under the chips: the step's own extras. */
		children?: Snippet;
	}

	let { number, icon, title, badge, aside, line, chips = [], last = false, selected = false, drag, menuOpen = false, onmenu, children }: Props = $props();

	let more = $state<HTMLElement>();
	function context(event: MouseEvent) {
		if (!onmenu || !more) return;
		event.preventDefault();
		onmenu(more, { x: event.clientX, y: event.clientY });
	}
</script>

<div class="flex min-w-0 gap-3" data-action-step={number ?? "trigger"}>
	<div class="relative flex w-8 flex-none flex-col items-center">
		<span class={cx("z-[1] mt-3 grid size-8 flex-none place-items-center rounded-full border text-(length:--text-sm)/(--lh) font-semibold", icon ? "border-accent bg-accent-subtle text-accent-text" : "border-line-strong bg-(--panel) text-fg")}>
			{#if icon}<Icon name={icon} size={14} />{:else}{number}{/if}
		</span>
		{#if !last}<span class="absolute bottom-[-12px] top-11 w-px bg-line" aria-hidden="true"></span>{/if}
	</div>
	<!-- svelte-ignore a11y_no_static_element_interactions -- a right-click opens the menu its ⋯ button opens -->
	<div class={cx("group relative flex min-w-0 flex-1 flex-col gap-2 rounded-(--r-3) border bg-(--panel) px-4 py-3", selected ? "border-accent shadow-[var(--shadow-selected)]" : "border-line")} oncontextmenu={context}>
		{#if drag}<DragHandle {drag} class="-left-0.5" />{/if}
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<span class="min-w-0 flex-1 text-(length:--text-md)/(--lh) font-semibold" data-action-step-title>{title}</span>
			{#if aside}<span class="text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{aside}</span>{/if}
			{#if badge}<ActionBadge kind={badge.kind} label={badge.label} />{/if}
			{#if onmenu}
				<span bind:this={more} class={cx(menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100")}>
					<IconButton label={`More for ${title}`} variant="bare" size={24} active={menuOpen} onclick={(event) => onmenu(event.currentTarget as HTMLElement)}><Icon name="ellipsis" size={14} /></IconButton>
				</span>
			{/if}
		</div>
		{#if line || chips.some((group) => group.items.length)}
			<div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#if line}<span class="min-w-0">{line}</span>{/if}
				{#each chips.filter((group) => group.items.length) as group (group.label)}
					<span class="min-w-0">· {group.label}</span>
					{#each group.items as item (item)}<CodeChip text={item} writes={group.writes} />{/each}
				{/each}
			</div>
		{/if}
		{#if children}{@render children()}{/if}
	</div>
</div>
