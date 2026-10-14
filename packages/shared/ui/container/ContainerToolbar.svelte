<script lang="ts" module>
	export type ContainerToolbarStatus = "creating" | "draft" | "ready" | "done";
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import { containerStatusInfo, type ContainerAgentState, type ContainerStatusCriteria, type ContainerStatusPr } from "../app/container-status.ts";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		status: ContainerToolbarStatus;
		/** The project skips the spec: it reads "Setting up" while it is created. */
		direct?: boolean;
		/** What the agent is doing: with the status it decides the status (Working only while it runs, a done project's agent at it again included; Needs input, Failed, Stopped otherwise). */
		agentState: ContainerAgentState;
		/** The spec's criteria: a done project with some still open (and not accepted) says how many are open. */
		criteria?: ContainerStatusCriteria | null;
		/** Its worktrees\' pull requests: all merged reads "Merged" once it is done. */
		prs?: readonly ContainerStatusPr[] | null;
		/** Tooltip on the status: why the agent stopped. */
		statusTitle?: string;
		/** Agent line, e.g. "Agent running, step 3 of 6". Hidden when empty. */
		agentText?: string;
		/** A test of a run still going failed: the agent line, which says how many failed, takes the failing colour. */
		agentFailing?: boolean;
		additions: number;
		deletions: number;
		/** Worktrees, e.g. "atlas @ ctr/bulk-select": in the tooltip of the line counts. */
		worktrees: string[];
		/** Shows a back button to the workspace. Leave it out while the sidebar, whose workspace row goes there too, is on screen. */
		onback?: () => void;
		/** Makes the title editable: called with the new title on Enter or blur. */
		ontitle?: (title: string) => void;
		/** Set to put the caret in the title (the menu's "Rename"); the field is otherwise entered by clicking it. */
		renaming?: boolean;
		/** The title field was left: the parent clears `renaming`. */
		onrenameend?: () => void;
		/** Under the title while it is edited: what does not change, e.g. "The folder and branch keep the name bulk-select". */
		renameHint?: string;
		/** Positioning from the page (it sits in the row of the view tabs). */
		class?: string;
		/** Shows a "Project menu" button at the right end; the parent hangs the project's menu (chat log, close, delete…) off the anchor. */
		onmenu?: (anchor: HTMLElement) => void;
	}

	let { title, status, direct = false, agentState, criteria = null, prs = null, statusTitle, agentText, agentFailing = false, additions, deletions, worktrees, onback, ontitle, renaming = false, onrenameend, renameHint, class: klass = "", onmenu }: Props = $props();

	let titleInput = $state<HTMLInputElement | null>(null);
	let editing = $state(false);
	$effect(() => {
		if (renaming && titleInput && document.activeElement !== titleInput) {
			titleInput.focus();
			titleInput.select();
		}
	});

	/** What is being typed into the title, while it differs from `title`. */
	let draft = $state<string | null>(null);

	function commitTitle() {
		const next = draft?.trim();
		draft = null;
		editing = false;
		onrenameend?.();
		if (next && next !== title) ontitle?.(next);
	}

	function titleKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (event.key === "Enter") event.currentTarget.blur();
		else if (event.key === "Escape") {
			draft = null;
			event.currentTarget.blur();
		}
	}

	const info = $derived(containerStatusInfo(status, { direct, agentState, criteria, prs }));

	const BUTTON = "inline-grid h-8 min-w-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg";
	const lines = $derived([`+${additions} −${deletions}`, ...worktrees].join("\n"));
</script>

<!-- The open project in one compact row, beside the view tabs: back, title, stage, what the agent does, changed lines and the menu. -->
<div class={cx("flex h-10 min-w-0 max-w-full flex-none items-center gap-2 rounded-panel border border-line bg-surface p-1 text-fg", !onback && "pl-3", klass)} data-project-bar>
	{#if onback}
		<button type="button" class={BUTTON} aria-label="Back to the workspace" data-tip="Back to the workspace" onclick={() => onback()}><Icon name="arrow-left" size={16} /></button>
	{/if}
	{#if ontitle}
		<!-- Sized by its text (the hidden twin), up to a limit. -->
		<span class="relative inline-grid min-w-10 max-w-[240px] text-body font-semibold">
			<span class="invisible col-start-1 row-start-1 truncate whitespace-pre" aria-hidden="true">{(draft ?? title) || " "}</span>
			<input
				value={draft ?? title}
				aria-label="Project title"
				maxlength="80"
				size="1"
				class="col-start-1 row-start-1 w-full min-w-0 truncate rounded-control border-none bg-transparent p-0 font-semibold text-fg hover:bg-surface-hover focus:bg-bg"
				bind:this={titleInput}
				oninput={(e) => (draft = e.currentTarget.value)}
				onfocus={() => (editing = true)}
				onblur={commitTitle}
				onkeydown={titleKey}
			/>
			{#if editing && renameHint}
				<span class="absolute left-0 top-full z-20 mt-2 whitespace-nowrap rounded-panel border border-line bg-surface px-3 py-1.5 text-small font-normal text-fg-muted shadow-overlay" data-rename-hint>{renameHint}</span>
			{/if}
		</span>
	{:else}
		<span class="min-w-0 max-w-[240px] truncate text-body font-semibold">{title}</span>
	{/if}
	<span class="flex flex-none" data-status-pill={info.kind}><Status tone={info.tone} label={info.label} title={statusTitle} /></span>
	{#if agentText}
		<span class={cx("flex min-w-0 max-w-[220px] items-center gap-1.5 whitespace-nowrap text-small", agentFailing ? "text-danger-text" : "text-info-text")} title={agentText} data-agent-line data-failing={agentFailing || undefined}>
			<Icon name={agentFailing ? "x-circle" : "loader"} size={14} class="flex-none" /><span class="min-w-0 truncate">{agentText}</span>
		</span>
	{/if}
	<span class="flex-none whitespace-nowrap text-small tabular-nums" title={lines} data-project-lines>
		<span class="text-ok-text">+{additions}</span>
		<span class="text-danger-text">−{deletions}</span>
	</span>
	{#if onmenu}
		<button type="button" aria-label="Project menu" aria-haspopup="menu" data-tip="Project menu" class={BUTTON} onclick={(event) => onmenu(event.currentTarget)}><Icon name="dots" size={16} /></button>
	{:else}
		<span class="w-1 flex-none"></span>
	{/if}
</div>
