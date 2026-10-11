<script lang="ts" module>
	export { containerStatusInfo, criteriaLabel, criteriaSentence, openCriteriaCount, type ContainerAgentState, type CriterionRef, type ContainerStatus, type ContainerStatusCriteria, type ContainerStatusInfo } from "./container-status.ts";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Status, { type StatusTone } from "../Status.svelte";
	import { containerStatusInfo, type ContainerAgentState, type ContainerStatus, type ContainerStatusCriteria } from "./container-status.ts";

	interface Props {
		title: string;
		status: ContainerStatus;
		/** The project skips the spec ("Start work without a spec"): it reads "Setting up" while it is created. */
		direct?: boolean;
		/** What the agent is doing: with the status it decides the label and its tone (running, needs input, stopped with an error). A done project whose agent is at it again reads "Working", "Was done". */
		agentState: ContainerAgentState;
		/** The spec's criteria: a done project with some still open (and not accepted) reads "K criteria open". */
		criteria?: ContainerStatusCriteria | null;
		/** Tooltip on the status label: why the agent stopped. */
		statusTitle?: string;
		additions: number;
		deletions: number;
		active: boolean;
		/**
		 * How far the work is: the agent's progress file (`file`), its own task list (`plan`) or the spec's criteria, as done
		 * of total. The bar fills to that share and the numbers follow the status, saying what they count ("3/9 steps, 33%",
		 * "3/5 tasks, 60%"; a done project's "9/10 criteria").
		 * Without it the bar shows the stage.
		 */
		progress?: { done: number; total: number; source?: "file" | "plan" | "criteria" } | null;
		/** One line under the numbers while the agent works: the step it is on (its working step). */
		caption?: string;
		/** The phase the work is in, from the agent's progress file: the caption reads "Phase 2/4: <caption>". */
		phase?: { current: number; total: number; title?: string } | null;
		/** The agent is blocked on a question: the bar and the caption turn yellow. */
		blocked?: boolean;
		/** A request for this project is in flight: its quick actions wait. */
		busy?: boolean;
		/** Picked with ⌘/Ctrl- or Shift-click, to act on several projects at once. */
		selected?: boolean;
		/** Its place in the merge queue, in a few words ("Queued #2", "Resolving conflicts", "Merge failed"). The old tone names (`accent`, `amber`, `red`) still map. */
		queue?: { label: string; tone: StatusTone | "accent" | "amber" | "red" } | null;
		/** The row was clicked; the event says whether ⌘/Ctrl or Shift was held. */
		onselect: (event: MouseEvent) => void;
		/** Quick action, shown while the agent runs: stop it. */
		onstop?: () => void;
		/** Quick action, shown when starting (or going on) is the next step. `startLabel` says which: "Work", "Resume". */
		onstart?: () => void;
		startLabel?: string;
		/** Quick action: close (archive) the project. */
		onclose?: () => void;
		/** Shows a "More" button on the row; the parent hangs the project's menu (close, delete…) off the anchor. */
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
		agentState,
		criteria = null,
		statusTitle,
		additions,
		deletions,
		active,
		progress = null,
		caption,
		phase = null,
		blocked = false,
		busy = false,
		selected = false,
		queue = null,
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

	const info = $derived(containerStatusInfo(status, { direct, agentState, criteria }));
	const LEGACY: Record<string, StatusTone> = { accent: "info", amber: "warn", red: "danger" };
	const queueTone = $derived<StatusTone | null>(queue ? (LEGACY[queue.tone] ?? (queue.tone as StatusTone)) : null);

	const total = $derived(progress ? Math.max(0, progress.total) : 0);
	const done = $derived(progress ? Math.min(total, Math.max(0, progress.done)) : 0);
	const percent = $derived(total > 0 ? Math.round((done / total) * 100) : 0);
	const phaseText = $derived(phase && phase.total > 0 ? `Phase ${Math.min(phase.current, phase.total)}/${phase.total}` : null);
	const unit = $derived(progress?.source === "criteria" ? "criteria" : progress?.source === "file" ? "steps" : "tasks");
	/** The count goes on a line of its own under a "K criteria open" label, where there is no caption. */
	const countBelow = $derived(total > 0 && info.kind === "done_open" && !caption);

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

{#snippet count()}
	<span class="min-w-0 truncate text-fg-muted" title={unit === "criteria" ? `${done} of ${total} acceptance criteria ticked` : `${done} of ${total} ${unit} done`} data-progress-text>{done}/{total} {unit}{status === "done" ? "" : `, ${percent}%`}</span>
{/snippet}

<!-- The row is one button; its quick actions lie over the row's top-right corner (a button cannot hold another). -->
<div class="group relative" data-project-drop={dropId} data-drop-active={dropActive || undefined} style="--row-actions:{actions.length * 26 + 2}px">
	<button
		type="button"
		onclick={onselect}
		aria-current={active ? "page" : undefined}
		data-selected={selected || undefined}
		class={cx(
			"flex w-full flex-col gap-2 rounded-panel border p-2.5 text-left text-fg transition-colors duration-150",
			dropActive ? "border-focus bg-accent-subtle" : selected ? "border-line-strong bg-surface-active" : active ? "border-line bg-accent-subtle" : "border-line bg-transparent hover:bg-surface-hover",
			// The canvas marks the row itself (`data-project-drop-over`) while blocks are dragged over it.
			"group-data-[project-drop-over]:border-focus group-data-[project-drop-over]:bg-accent-subtle",
		)}
	>
		<span class="flex items-center gap-2">
			{#if selected}
				<span class="grid size-4 flex-none place-items-center rounded-control bg-accent text-accent-contrast" aria-hidden="true" data-row-selected><Icon name="check" size={14} /></span>
			{/if}
			<!-- The title makes room for the actions only while they show. -->
			<span
				class={cx("min-w-0 flex-1 truncate text-body font-medium", actions.length > 0 && "group-focus-within:pr-[var(--row-actions)] group-hover:pr-[var(--row-actions)] [@media(hover:none)]:pr-[var(--row-actions)]")}
				{title}>{title}</span
			>
		</span>
		{#if total > 0}
			<span class="block h-[3px] overflow-hidden rounded-control bg-line" aria-hidden="true" data-progress-bar data-blocked={blocked || undefined}>
				<span class={cx("block h-full rounded-control", blocked ? "bg-warn" : percent === 100 ? "bg-ok" : info.kind === "done_open" ? "bg-warn" : "bg-info")} style="width:{percent}%"></span>
			</span>
		{:else}
			<span class="flex gap-0.5" aria-hidden="true">
				{#each [1, 2, 3] as i (i)}
					<span class={cx("h-[3px] flex-1 rounded-control", i < info.stageIndex ? "bg-fg-muted" : i === info.stageIndex ? "bg-fg" : "bg-line")}></span>
				{/each}
			</span>
		{/if}
		<!-- One line where the row is wide enough; in a narrow sidebar the count and the lines changed go under the status, whole. -->
		<span class="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap text-small text-fg-muted">
			<span class="inline-flex min-w-0 max-w-full" title={statusTitle} data-status-label><Status variant="plain" tone={info.tone} label={info.label} class="min-w-0 shrink" /></span>
			{#if status === "done" && info.kind === "working"}<span class="text-fg-muted">Was done</span>{/if}
			<!-- In the background the label is long and the caption says what runs: the count would only be cut off. -->
			{#if total > 0 && !countBelow && info.kind !== "background"}{@render count()}{/if}
			<span class="ml-auto flex flex-none gap-2 font-mono" data-row-lines>
				<span class="text-ok-text" aria-label="{additions} lines added">+{additions}</span>
				<span class="text-danger-text" aria-label="{deletions} lines removed">−{deletions}</span>
			</span>
		</span>
		{#if countBelow}
			<!-- "K criteria open" leaves no room on the line above: the count goes under it, whole. -->
			<span class="-mt-0.5 flex min-w-0 items-center gap-1.5 text-small text-fg-muted">
				{@render count()}
			</span>
		{/if}
		{#if queue}
			<!-- "Merge queue:" and its state share a line where they fit; the state goes under it in a narrow sidebar. -->
			<span class="-mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-small" title="Merge queue" data-merge-queue={queue.label}>
				<span class="flex flex-none items-center gap-1.5 text-fg-muted"><Icon name="pull-request" size={14} class="flex-none" />Merge queue:</span>
				<Status variant="plain" tone={queueTone ?? "neutral"} label={queue.label} class="min-w-0 shrink" />
			</span>
		{/if}
		{#if caption}
			<span class={cx("-mt-0.5 flex min-w-0 items-center gap-1.5 text-small", blocked ? "text-warn-text" : "text-fg-muted")} data-progress-caption data-blocked={blocked || undefined}>
				{#if blocked}<Icon name="alert" size={14} class="flex-none" />{/if}
				<span class="min-w-0 truncate" title={phase?.title ? `${phaseText}, ${phase.title}: ${caption}` : caption}>{#if phaseText}<span data-progress-phase>{phaseText}</span>{": "}{/if}{caption}</span>
			</span>
		{/if}
	</button>
	{#if renaming}
		<!-- Over the title: a button cannot hold an input. -->
		<div class="absolute inset-x-[7px] top-[5px] z-10 flex flex-col gap-1 rounded-panel border border-line bg-surface p-1 shadow-overlay" data-row-rename>
			<input
				aria-label="Project title"
				maxlength="80"
				class="h-8 w-full min-w-0 rounded-control border border-line-strong bg-surface px-2 text-body font-medium text-fg"
				oninput={(e) => (draft = e.currentTarget.value)}
				onblur={finishRename}
				onkeydown={renameKey}
				{@attach startRename}
			/>
			{#if renameHint}<span class="px-1 pb-0.5 text-small text-fg-muted">{renameHint}</span>{/if}
		</div>
	{/if}
	{#if actions.length > 0 && !renaming}
		<div
			class="absolute right-[5px] top-[6px] flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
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
						"grid size-6 place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover disabled:opacity-50",
						action.danger ? "hover:text-danger-text" : "hover:text-fg",
					)}
					onclick={(event) => action.run(event.currentTarget)}
				>
					<Icon name={action.icon} size={16} />
				</button>
			{/each}
		</div>
	{/if}
</div>
