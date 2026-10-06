<script lang="ts" module>
	export { containerStatusInfo, openCriteriaCount, type ContainerAgentState, type ContainerStatus, type ContainerStatusCriteria, type ContainerStatusInfo } from "./container-status.ts";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";
	import { containerStatusInfo, type ContainerAgentState, type ContainerStatus, type ContainerStatusCriteria } from "./container-status.ts";

	interface Props {
		title: string;
		status: ContainerStatus;
		/** The project skips the spec ("Work →"): it reads SETTING UP while it is created. */
		direct?: boolean;
		/** What the agent is doing: with the status it decides the label and the dot (running, needs input, stopped with an error). A done project whose agent is at it again reads WORKING · was done. */
		agentState: ContainerAgentState;
		/** The spec's criteria: a done project with some still open (and not accepted) reads DONE · N OPEN. */
		criteria?: ContainerStatusCriteria | null;
		/** Tooltip on the status label: why the agent stopped. */
		statusTitle?: string;
		additions: number;
		deletions: number;
		active: boolean;
		/**
		 * How far the work is: the agent's progress file (`file`), its own task list (`plan`) or the spec's criteria, as done
		 * of total. The bar fills to that share and the numbers follow the status, saying what they count ("3/9 steps · 33%",
		 * "3/5 tasks · 60%"; a done project's "9/10 criteria").
		 * Without it the bar shows the stage.
		 */
		progress?: { done: number; total: number; source?: "file" | "plan" | "criteria" } | null;
		/** One line under the numbers while the agent works: the step it is on (its working step). */
		caption?: string;
		/** The phase the work is in, from the agent's progress file: the caption reads "Phase 2/4 · <caption>". */
		phase?: { current: number; total: number; title?: string } | null;
		/** The agent is blocked on a question: the bar and the caption turn amber. */
		blocked?: boolean;
		/** While the agent runs: the steps it finished in the working step, oldest first. Only the newest shows under the caption, and none while a step is live. */
		steps?: string[];
		/** While the agent runs: the step it is on now ("Reading schema.ts"), with a spinner, in place of the finished one. */
		live?: string | null;
		/** A request for this project is in flight: its quick actions wait. */
		busy?: boolean;
		/** Picked with ⌘/Ctrl- or Shift-click, to act on several projects at once. */
		selected?: boolean;
		/** Its place in the merge queue, in a few words ("queued #2", "resolving conflicts", "merge failed"). */
		queue?: { label: string; tone: "accent" | "amber" | "red" } | null;
		/** The row was clicked; the event says whether ⌘/Ctrl or Shift was held. */
		onselect: (event: MouseEvent) => void;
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
		steps = [],
		live = null,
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
	const needsInput = $derived(info.kind === "needs_input");
	/** One line under the caption, not the history: the step the agent is on, else the one it finished last. */
	const liveStep = $derived(agentState === "running" ? live : null);
	const shownSteps = $derived(agentState === "running" && !liveStep ? steps.slice(-1) : []);
	const TONES = { accent: "text-accent-text", amber: "text-amber", green: "text-green", red: "text-red", muted: "text-fg-3" };

	const total = $derived(progress ? Math.max(0, progress.total) : 0);
	const done = $derived(progress ? Math.min(total, Math.max(0, progress.done)) : 0);
	const percent = $derived(total > 0 ? Math.round((done / total) * 100) : 0);
	const phaseText = $derived(phase && phase.total > 0 ? `Phase ${Math.min(phase.current, phase.total)}/${phase.total}` : null);
	const unit = $derived(progress?.source === "criteria" ? "criteria" : progress?.source === "file" ? "steps" : "tasks");
	/** The count goes on a line of its own under a DONE · N OPEN label, where there is no caption. */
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
	<span class="min-w-0 truncate text-fg-3" title={unit === "criteria" ? `${done} of ${total} acceptance criteria ticked` : `${done} of ${total} ${unit} done`} data-progress-text>{done}/{total} {unit}{status === "done" ? "" : ` · ${percent}%`}</span>
{/snippet}

<!-- The row is one button; its quick actions lie over the row's top-right corner (a button cannot hold another). -->
<div class="group relative" data-project-drop={dropId} data-drop-active={dropActive || undefined} style="--row-actions:{actions.length * 23 + 2}px">
	<button
		type="button"
		onclick={onselect}
		aria-current={active ? "page" : undefined}
		data-selected={selected || undefined}
		class={cx(
			"flex w-full flex-col gap-[7px] rounded-[9px] border p-[10px] text-left text-fg transition-colors duration-100",
			dropActive ? "border-accent bg-accent/18" : selected ? "border-accent bg-accent/10" : active ? "border-accent/40 bg-accent/13" : "border-line-dim bg-transparent hover:bg-white/4",
			// The canvas marks the row itself (`data-project-drop-over`) while blocks are dragged over it.
			"group-data-[project-drop-over]:border-accent group-data-[project-drop-over]:bg-accent/18",
		)}
	>
		<span class="flex items-center gap-[7px]">
			{#if selected}
				<span class="grid size-[13px] flex-none place-items-center rounded-[4px] bg-accent text-[9px] leading-none text-white" aria-hidden="true" data-row-selected>✓</span>
			{/if}
			{#if needsInput}
				<StatusDot tone="amber" size={7} halo label="agent needs input" />
			{:else if info.tone === "red"}
				<StatusDot tone="red" size={7} label="agent stopped with an error" />
			{:else if agentState === "running"}
				<StatusDot tone="accent" size={7} halo label="agent running" />
			{:else if agentState === "background"}
				<StatusDot tone="accent" size={7} label="work running in the background" />
			{/if}
			<!-- The title makes room for the actions only while they show. -->
			<span
				class={cx("min-w-0 flex-1 truncate text-[12.5px] font-medium", actions.length > 0 && "group-focus-within:pr-[var(--row-actions)] group-hover:pr-[var(--row-actions)] [@media(hover:none)]:pr-[var(--row-actions)]")}
				{title}>{title}</span
			>
		</span>
		{#if total > 0}
			<span class="block h-[3px] overflow-hidden rounded-[2px] bg-line-soft" aria-hidden="true" data-progress-bar data-blocked={blocked || undefined}>
				<span class={cx("block h-full rounded-[2px] transition-[width] duration-300", blocked ? "bg-amber" : percent === 100 ? "bg-green" : info.kind === "done_open" ? "bg-amber" : "bg-accent")} style="width:{percent}%"></span>
			</span>
		{:else}
			<span class="flex gap-[2px]" aria-hidden="true">
				{#each [1, 2, 3] as i (i)}
					<span class={cx("h-[3px] flex-1 rounded-[2px]", i < info.stageIndex ? "bg-accent" : i === info.stageIndex ? "bg-fg" : "bg-line-soft")}></span>
				{/each}
			</span>
		{/if}
		<span class="flex items-center gap-[8px] whitespace-nowrap font-mono text-[10.5px] text-fg-4">
			<span class={TONES[info.tone]} title={statusTitle} data-status-label>{info.label}</span>
			{#if status === "done" && info.kind === "working"}<span class="text-fg-5">was done</span>{/if}
			<!-- In the background the label is long and the caption says what runs: the count would only be cut off. -->
			{#if total > 0 && !countBelow && info.kind !== "background"}{@render count()}{/if}
			<span class="flex-1"></span>
			<span class="text-green">+{additions}</span>
			<span class="text-red">−{deletions}</span>
		</span>
		{#if countBelow}
			<!-- DONE · N OPEN leaves no room on the line above: the count goes under it, whole. -->
			<span class="-mt-[2px] flex min-w-0 items-center gap-[6px] font-mono text-[10.5px] text-fg-4">
				<span class="flex-none text-fg-6" aria-hidden="true">↳</span>
				{@render count()}
			</span>
		{/if}
		{#if queue}
			<span class={cx("-mt-[2px] flex min-w-0 items-center gap-[6px] font-mono text-[10.5px]", TONES[queue.tone])} title="Merge queue" data-merge-queue={queue.label}>
				<Icon name="pull-request" size={11} class="flex-none" />
				<span class="min-w-0 truncate">merge queue · {queue.label}</span>
			</span>
		{/if}
		{#if caption}
			<span class={cx("-mt-[2px] flex min-w-0 items-center gap-[6px] text-[11px]", blocked ? "text-amber" : "text-fg-4")} data-progress-caption data-blocked={blocked || undefined}>
				<span class={cx("flex-none", blocked ? "text-amber" : "text-fg-6")} aria-hidden="true">{blocked ? "!" : "↳"}</span>
				<span class="min-w-0 truncate" title={phase?.title ? `${phaseText}: ${phase.title} · ${caption}` : caption}>{#if phaseText}<span class={blocked ? undefined : "text-fg-3"} data-progress-phase>{phaseText}</span>{" · "}{/if}{caption}</span>
			</span>
		{/if}
		{#if shownSteps.length > 0 || liveStep}
			<span class="-mt-[4px] flex min-w-0 flex-col gap-[2px] pl-[16px] font-mono text-[10.5px] leading-[1.45]" data-row-steps>
				{#each shownSteps as step, i (i)}
					<span class="flex min-w-0 items-center gap-[6px] text-fg-5" data-row-step><span class="w-[9px] flex-none text-center" aria-hidden="true">✓</span><span class="min-w-0 truncate" title={step}>{step}</span></span>
				{/each}
				{#if liveStep}
					<span class="flex min-w-0 items-center gap-[6px] text-fg-3" data-row-step-live><span class="grid w-[9px] flex-none place-items-center"><Spinner size={5} /></span><span class="min-w-0 truncate" title={liveStep}>{liveStep}</span></span>
				{/if}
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
