<script lang="ts">
	/*
	 * One action or workflow on the Actions page: its icon, title, kind line and last commit; the trigger; the badges
	 * (Script only, Agent …, approvals); the last run. A drag handle at its left edge (the row is dragged into a chat, a
	 * workflow or a project), Run, Edit and ⋯ on hover or focus, and a right-click opens the same menu as ⋯. On a narrow
	 * list the columns wrap under the title instead of scrolling sideways.
	 */
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import IconButton from "../IconButton.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import DragHandle from "../resource/DragHandle.svelte";
	import ActionBadge, { type ActionBadgeKind } from "./ActionBadge.svelte";

	interface Props {
		title: string;
		href: string;
		icon: IconName;
		/** "Workflow · 5 steps", then the description. */
		line: string;
		/** "a41c9e2 · Fix depot content root", or the draft's branch. */
		commit?: string | null;
		trigger: { icon: IconName; text: string };
		badges: { kind: ActionBadgeKind; label?: string }[];
		lastRun: { label: string; tone: StatusTone };
		/** What a drag of the handle carries (`resourceDrag`). Left out, the row is not draggable. */
		drag?: Record<string, unknown>;
		/** Its menu is open: ⋯ stays shown. */
		menuOpen?: boolean;
		/** The person may run it (a viewer may not, a draft cannot be). */
		canRun?: boolean;
		canEdit?: boolean;
		onrun?: () => void;
		onedit?: () => void;
		/** ⋯, or a right-click (with its point). */
		onmenu?: (anchor: HTMLElement, point?: { x: number; y: number }) => void;
	}

	let { title, href, icon, line, commit = null, trigger, badges, lastRun, drag, menuOpen = false, canRun = true, canEdit = true, onrun, onedit, onmenu }: Props = $props();

	let more = $state<HTMLElement>();
	function context(event: MouseEvent) {
		if (!onmenu || !more) return;
		event.preventDefault();
		onmenu(more, { x: event.clientX, y: event.clientY });
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -- a right-click opens the menu its ⋯ button opens -->
<div class="group relative flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 py-3 pl-6 pr-3 hover:bg-(--hover) focus-within:bg-(--hover)" oncontextmenu={context} data-action-row={title}>
	{#if drag}<DragHandle {drag} />{/if}
	<div class="flex min-w-[16rem] flex-[2_1_18rem] items-start gap-3">
		<span class="grid size-9 flex-none place-items-center rounded-(--r-2) border border-line bg-bg-subtle text-(--text-2)"><Icon name={icon} size={16} /></span>
		<div class="flex min-w-0 flex-col gap-0.5">
			<a {href} class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg no-underline hover:underline" data-action-title>{title}</a>
			<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{line}</span>
			{#if commit}<span class="flex min-w-0 items-center gap-1 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-action-commit><Icon name="git-commit-horizontal" size={12} class="flex-none" /><span class="truncate">{commit}</span></span>{/if}
		</div>
	</div>
	<div class="flex min-w-0 flex-[1_1_12rem] items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-action-trigger><Icon name={trigger.icon} size={14} class="flex-none" /><span class="min-w-0">{trigger.text}</span></div>
	<div class="flex min-w-0 flex-[1_1_12rem] flex-wrap items-center gap-1.5">
		{#each badges as badge (badge.kind + (badge.label ?? ""))}<ActionBadge kind={badge.kind} label={badge.label} />{/each}
	</div>
	<div class="flex min-w-0 flex-none items-center justify-end gap-1 max-sm:w-full max-sm:justify-between">
		<span data-action-last-run={lastRun.label}><Status label={lastRun.label} tone={lastRun.tone} /></span>
		<span class={["flex items-center gap-0.5", menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"]}>
			{#if onrun}<IconButton label={canRun ? `Run ${title}` : "Cannot be run"} variant="bare" size={28} disabled={!canRun} onclick={onrun}><Icon name="play" size={14} /></IconButton>{/if}
			{#if onedit}<IconButton label={`Edit ${title}`} variant="bare" size={28} disabled={!canEdit} onclick={onedit}><Icon name="pencil" size={14} /></IconButton>{/if}
			{#if onmenu}
				<span bind:this={more} data-action-more>
					<IconButton label={`More for ${title}`} variant="bare" size={28} active={menuOpen} onclick={(event) => onmenu(event.currentTarget as HTMLElement)}><Icon name="ellipsis" size={14} /></IconButton>
				</span>
			{/if}
		</span>
	</div>
</div>
