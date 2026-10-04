<script lang="ts" module>
	export type ContainerStatus = "creating" | "draft" | "ready" | "done";

	export interface ContainerStatusInfo {
		label: string;
		tone: "accent" | "amber" | "green";
		/** Position in Explore → Draft → Working → Done (0–3). */
		stageIndex: number;
	}

	const STATUS: Record<ContainerStatus, ContainerStatusInfo> = {
		creating: { label: "WRITING SPEC", tone: "accent", stageIndex: 0 },
		draft: { label: "DRAFT", tone: "amber", stageIndex: 1 },
		ready: { label: "WORKING", tone: "accent", stageIndex: 2 },
		done: { label: "DONE", tone: "green", stageIndex: 3 },
	};

	/**
	 * Label, tone and stage for a container status. `direct`: the project skips the spec, so while it is created it is being set up.
	 * `working`: a done project whose agent is at work again reads WORKING (it stays at the Done stage, which it falls back to).
	 */
	export function containerStatusInfo(status: ContainerStatus, direct = false, working = false): ContainerStatusInfo {
		if (status === "creating" && direct) return { ...STATUS.creating, label: "SETTING UP" };
		if (status === "done" && working) return { ...STATUS.ready, stageIndex: STATUS.done.stageIndex };
		return STATUS[status];
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		title: string;
		status: ContainerStatus;
		/** The project skips the spec ("Work →"): it reads SETTING UP while it is created. */
		direct?: boolean;
		agentRunning: boolean;
		/** The work was done and an agent is at it again: the row reads WORKING · was done until the turn ends. */
		working?: boolean;
		/** The agent is waiting on the user; replaces the status text. */
		needsInput?: boolean;
		additions: number;
		deletions: number;
		active: boolean;
		/**
		 * How far the work is: the agent's own task list (or, without one, the spec's criteria) as done of total.
		 * The bar fills to that share and the numbers follow the status ("3/5 · 60%"). Without it the bar shows the stage.
		 */
		progress?: { done: number; total: number } | null;
		/** One line under the numbers while the agent works: the task it is on. */
		caption?: string;
		/** A request for this project is in flight: its quick actions wait. */
		busy?: boolean;
		onselect: () => void;
		/** Quick action, shown while the agent runs: stop it. */
		onstop?: () => void;
		/** Quick action, shown when starting (or going on) is the next step. `startLabel` says which: "Work", "Resume". */
		onstart?: () => void;
		startLabel?: string;
		/** Quick action: close (archive) the project. */
		onclose?: () => void;
		/** Shows a "⋯" button on the row; the parent hangs the project's menu (close, delete…) off the anchor. */
		onmenu?: (anchor: HTMLElement) => void;
		/** The title is being renamed: an input lies over it. Enter or leaving it calls `onrename`, Escape `onrenamecancel`. */
		renaming?: boolean;
		onrename?: (title: string) => void;
		onrenamecancel?: () => void;
		/** Under the rename field: what does not change, e.g. "The folder and branch keep the name bulk-select". */
		renameHint?: string;
		/** The project's id as `data-project-drop`: a block dragged off the canvas onto the row is linked into the project. */
		dropId?: string;
		/** A block is being dragged over the row. */
		dropActive?: boolean;
	}

	let {
		title,
		status,
		direct = false,
		agentRunning,
		working = false,
		needsInput = false,
		additions,
		deletions,
		active,
		progress = null,
		caption,
		busy = false,
		onselect,
		onstop,
		onstart,
		startLabel = "Work",
		onclose,
		onmenu,
		renaming = false,
		onrename,
		onrenamecancel,
		renameHint,
		dropId,
		dropActive = false,
	}: Props = $props();

	const info = $derived(containerStatusInfo(status, direct, working));
	const TONES = { accent: "text-accent-text", amber: "text-amber", green: "text-green" };

	const total = $derived(progress ? Math.max(0, progress.total) : 0);
	const done = $derived(progress ? Math.min(total, Math.max(0, progress.done)) : 0);
	const percent = $derived(total > 0 ? Math.round((done / total) * 100) : 0);

	/** What is typed into the rename field. */
	let draft = $state("");
	let cancelled = false;
	function startRename(input: HTMLInputElement) {
		draft = title;
		cancelled = false;
		input.value = title;
		input.focus();
		input.select();
	}
	function finishRename() {
		if (cancelled) return;
		const next = draft.trim();
		if (next && next !== title) onrename?.(next);
		else onrenamecancel?.();
	}
	function renameKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		event.stopPropagation();
		if (event.key === "Enter") event.currentTarget.blur();
		else if (event.key === "Escape") {
			cancelled = true;
			onrenamecancel?.();
		}
	}

	interface Action {
		id: string;
		label: string;
		icon: IconName;
		run: (anchor: HTMLElement) => void;
		danger?: boolean;
		menu?: boolean;
	}
	const actions = $derived<Action[]>([
		...(onstop ? [{ id: "stop", label: "Stop agent", icon: "stop" as const, run: () => onstop(), danger: true }] : []),
		...(onstart ? [{ id: "start", label: startLabel, icon: "play" as const, run: () => onstart() }] : []),
		...(onclose ? [{ id: "close", label: "Close project (archive)", icon: "archive" as const, run: () => onclose() }] : []),
		...(onmenu ? [{ id: "menu", label: `Actions for ${title}`, icon: "dots" as const, run: (anchor: HTMLElement) => onmenu(anchor), menu: true }] : []),
	]);
</script>

<!-- The row is one button; its quick actions lie over the row's top-right corner (a button cannot hold another). -->
<div class="group relative" data-project-drop={dropId} data-drop-active={dropActive || undefined} style="--row-actions:{actions.length * 23 + 2}px">
	<button
		type="button"
		onclick={onselect}
		aria-current={active ? "page" : undefined}
		class={cx(
			"flex w-full flex-col gap-[7px] rounded-[9px] border p-[10px] text-left text-fg transition-colors duration-100",
			dropActive ? "border-accent bg-accent/18" : active ? "border-accent/40 bg-accent/13" : "border-line-dim bg-transparent hover:bg-white/4",
			// The canvas marks the row itself (`data-project-drop-over`) while blocks are dragged over it.
			"group-data-[project-drop-over]:border-accent group-data-[project-drop-over]:bg-accent/18",
		)}
	>
		<span class="flex items-center gap-[7px]">
			{#if needsInput}
				<StatusDot tone="amber" size={7} halo label="agent needs input" />
			{:else if agentRunning}
				<StatusDot tone="accent" size={7} halo label="agent running" />
			{/if}
			<!-- The title makes room for the actions only while they show. -->
			<span
				class={cx("min-w-0 flex-1 truncate text-[12.5px] font-medium", actions.length > 0 && "group-focus-within:pr-[var(--row-actions)] group-hover:pr-[var(--row-actions)] [@media(hover:none)]:pr-[var(--row-actions)]")}
				{title}>{title}</span
			>
		</span>
		{#if total > 0}
			<span class="block h-[3px] overflow-hidden rounded-[2px] bg-line-soft" aria-hidden="true" data-progress-bar>
				<span class={cx("block h-full rounded-[2px] transition-[width] duration-300", percent === 100 ? "bg-green" : "bg-accent")} style="width:{percent}%"></span>
			</span>
		{:else}
			<span class="flex gap-[2px]" aria-hidden="true">
				{#each [1, 2, 3] as i (i)}
					<span class={cx("h-[3px] flex-1 rounded-[2px]", i < info.stageIndex ? "bg-accent" : i === info.stageIndex ? "bg-fg" : "bg-line-soft")}></span>
				{/each}
			</span>
		{/if}
		<span class="flex items-center gap-[8px] whitespace-nowrap font-mono text-[10.5px] text-fg-4">
			{#if needsInput}
				<span class="text-amber">NEEDS INPUT</span>
			{:else}
				<span class={TONES[info.tone]}>{info.label}</span>
				{#if working && status === "done"}<span class="text-fg-5">was done</span>{/if}
			{/if}
			{#if total > 0}
				<span class="min-w-0 truncate text-fg-3" title={`${done} of ${total} tasks done`} data-progress-text>{done}/{total} · {percent}%</span>
			{/if}
			<span class="flex-1"></span>
			<span class="text-green">+{additions}</span>
			<span class="text-red">−{deletions}</span>
		</span>
		{#if caption}
			<span class="-mt-[2px] flex min-w-0 items-center gap-[6px] text-[11px] text-fg-4" data-progress-caption>
				<span class="flex-none text-fg-6" aria-hidden="true">↳</span>
				<span class="min-w-0 truncate" title={caption}>{caption}</span>
			</span>
		{/if}
	</button>
	{#if renaming}
		<!-- Over the title: a button cannot hold an input. -->
		<div class="absolute inset-x-[7px] top-[5px] z-10 flex flex-col gap-[4px] rounded-[7px] border border-accent/50 bg-surface-2 p-[4px] shadow-lg" data-row-rename>
			<input
				aria-label="Project title"
				maxlength="80"
				class="w-full min-w-0 rounded-[4px] border-none bg-input px-[6px] py-[4px] text-[12.5px] font-medium text-fg outline-none"
				oninput={(e) => (draft = e.currentTarget.value)}
				onblur={finishRename}
				onkeydown={renameKey}
				{@attach startRename}
			/>
			{#if renameHint}<span class="px-[4px] pb-[2px] text-[10.5px] leading-[1.4] text-fg-4">{renameHint}</span>{/if}
		</div>
	{/if}
	{#if actions.length > 0 && !renaming}
		<div
			class="absolute right-[5px] top-[6px] flex items-center gap-px opacity-0 transition-opacity duration-100 focus-within:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
			data-row-actions
		>
			{#each actions as action (action.id)}
				<button
					type="button"
					aria-label={action.menu ? action.label : `${action.label}: ${title}`}
					aria-haspopup={action.menu ? "menu" : undefined}
					title={action.menu ? "Project actions" : action.label}
					disabled={busy && !action.menu}
					data-row-action={action.id}
					class={cx(
						"grid size-[22px] place-items-center rounded-[6px] border-none bg-transparent text-fg-4 transition-colors duration-100 hover:bg-white/8 disabled:opacity-45",
						action.danger ? "hover:text-red-text" : "hover:text-fg",
					)}
					onclick={(event) => action.run(event.currentTarget)}
				>
					<Icon name={action.icon} size={action.id === "menu" ? 14 : 12} />
				</button>
			{/each}
		</div>
	{/if}
</div>
