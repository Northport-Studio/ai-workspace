<script lang="ts" module>
	export type ContainerToolbarStatus = "creating" | "draft" | "ready" | "done";
</script>

<script lang="ts">
	import StatusDot from "../StatusDot.svelte";
	import { containerStatusInfo, type ContainerAgentState, type ContainerStatusCriteria, type ContainerStatusInfo } from "../app/container-status.ts";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		status: ContainerToolbarStatus;
		/** The project skips the spec ("Work →"): it reads SETTING UP while it is created. */
		direct?: boolean;
		/** What the agent is doing: with the status it decides the pill (WORKING only while it runs, a done project's agent at it again included; NEEDS INPUT, ERROR, STOPPED otherwise). */
		agentState: ContainerAgentState;
		/** The spec's criteria: a done project with some still open (and not accepted) reads DONE · N OPEN. */
		criteria?: ContainerStatusCriteria | null;
		/** Tooltip on the status pill: why the agent stopped. */
		statusTitle?: string;
		/** Agent line, e.g. "agent running · step 3/6". Hidden when empty. */
		agentText?: string;
		additions: number;
		deletions: number;
		/** Worktrees, e.g. "atlas @ ctr/bulk-select": in the tooltip of the line counts. */
		worktrees: string[];
		/** Shows a "←" back to the workspace. Leave it out while the sidebar, whose workspace row goes there too, is on screen. */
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
		/** Shows a "⋯" button at the right end; the parent hangs the project's menu (chat log, close, delete…) off the anchor. */
		onmenu?: (anchor: HTMLElement) => void;
	}

	let { title, status, direct = false, agentState, criteria = null, statusTitle, agentText, additions, deletions, worktrees, onback, ontitle, renaming = false, onrenameend, renameHint, class: klass = "", onmenu }: Props = $props();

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

	const info = $derived(containerStatusInfo(status, { direct, agentState, criteria }));
	const TONES: Record<ContainerStatusInfo["tone"], string> = {
		accent: "bg-accent/18 text-accent-text",
		amber: "bg-amber-tint/16 text-amber",
		green: "bg-green-tint/14 text-green",
		red: "bg-red-tint/14 text-red",
		muted: "bg-hover text-fg-3",
	};

	const BUTTON = "inline-grid h-[28px] flex-none place-items-center rounded-[7px] border-none bg-transparent px-[8px] text-[12px] text-fg-3 transition-colors duration-100 hover:bg-hover-2 hover:text-fg";
	const lines = $derived([`+${additions} −${deletions}`, ...worktrees].join("\n"));
</script>

<!-- The open project in one compact row, beside the view tabs: back, title, stage, what the agent does, changed lines and the menu. -->
<div class={cx("flex h-[36px] min-w-0 max-w-full flex-none items-center gap-[8px] rounded-[10px] border border-line-soft bg-surface-3 p-[3px] text-fg", !onback && "pl-[10px]", klass)} data-project-bar>
	{#if onback}
		<button type="button" class={cx(BUTTON, "px-[7px] font-mono")} title="Back to the workspace" aria-label="Back to the workspace" onclick={() => onback()}>←</button>
	{/if}
	{#if ontitle}
		<!-- Sized by its text (the hidden twin), up to a limit. -->
		<span class="relative inline-grid min-w-[40px] max-w-[240px] text-[13px] font-semibold">
			<span class="invisible col-start-1 row-start-1 truncate whitespace-pre" aria-hidden="true">{(draft ?? title) || " "}</span>
			<input
				value={draft ?? title}
				aria-label="Project title"
				maxlength="80"
				size="1"
				class="col-start-1 row-start-1 w-full min-w-0 truncate rounded-[4px] border-none bg-transparent p-0 font-semibold text-fg outline-none hover:bg-white/4 focus:bg-input"
				bind:this={titleInput}
				oninput={(e) => (draft = e.currentTarget.value)}
				onfocus={() => (editing = true)}
				onblur={commitTitle}
				onkeydown={titleKey}
			/>
			{#if editing && renameHint}
				<span class="absolute left-0 top-full z-20 mt-[9px] whitespace-nowrap rounded-[6px] border border-line-2 bg-surface-3 px-[8px] py-[4px] text-[11px] font-normal text-fg-3 shadow-lg" data-rename-hint>{renameHint}</span>
			{/if}
		</span>
	{:else}
		<span class="min-w-0 max-w-[240px] truncate text-[13px] font-semibold">{title}</span>
	{/if}
	<span class={cx("flex-none whitespace-nowrap rounded-full px-[7px] py-[2px] font-mono text-[10.5px]", TONES[info.tone], (info.kind === "working" || info.kind === "background") && "bg-accent/20")} title={statusTitle} data-status-pill={info.kind}>{info.label}</span>
	{#if agentText}
		<span class="flex min-w-0 max-w-[220px] items-center gap-[6px] whitespace-nowrap font-mono text-[10.5px] text-accent-text" title={agentText}>
			<StatusDot tone="accent" size={7} halo /><span class="min-w-0 truncate">{agentText}</span>
		</span>
	{/if}
	<span class="flex-none whitespace-nowrap font-mono text-[10.5px]" title={lines} data-project-lines>
		<span class="text-green">+{additions}</span>
		<span class="text-red">−{deletions}</span>
	</span>
	{#if onmenu}
		<button type="button" aria-label="Project menu" aria-haspopup="menu" title="Project menu" class={cx(BUTTON, "font-mono")} onclick={(event) => onmenu(event.currentTarget)}>⋯</button>
	{:else}
		<span class="w-[4px] flex-none"></span>
	{/if}
</div>
