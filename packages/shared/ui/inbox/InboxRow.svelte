<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { ObjectType } from "../objects/types.ts";

	export type InboxBadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info" | "outline";
	export interface InboxRowChip {
		type: ObjectType;
		id?: string;
		title?: string;
		href?: string;
	}
	/** The run of the item the thread is about: "#1192 gpu-box", its diff, and while it runs its step and progress. */
	export interface InboxRowRun {
		number: number;
		machine: string | null;
		href?: string;
		additions: number;
		deletions: number;
		/** Files the diff touches: "3 files" beside it. 0 or absent: not said. */
		files?: number;
		/** "Running tests · 3 of 5"; null when it is not running. */
		step: string | null;
		/** 0–100; null when not known. */
		progress: number | null;
	}
	export interface InboxRowAct {
		id: string;
		label: string;
		icon?: IconName;
		primary?: boolean;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import AgentMark from "../objects/AgentMark.svelte";
	import ObjectChip from "../objects/ObjectChip.svelte";
	import { agentMarkFor } from "../objects/agent-mark.ts";

	/**
	 * A thread in the Inbox list (Pane's `.p-row.multi` in `inbox.html`): who it is from (a person, an agent, or a
	 * source such as CI), what needs doing, the project, when, the subject, linked chips, and the offers that can be
	 * taken right there (Approve, an answer, Retry). A dot when unread; a check box for the bulk bar.
	 */
	interface Props {
		id: string;
		from: string;
		/** Who it is from: an agent's mark, a person's avatar, or the source's icon. */
		kind: "agent" | "person" | "source";
		/** The agent's provider (`claude`), for its mark. */
		agent?: string;
		/** The source's icon (CI's circle-x). */
		icon?: IconName;
		/** The source's colour: danger for a failure. */
		tone?: "danger" | "neutral";
		badge?: { label: string; tone: InboxBadgeTone; icon?: IconName } | null;
		/** Next to the sender: "in #harbor", the message count. */
		via?: string | null;
		project?: { key: string; name: string; hue: number } | null;
		time: string;
		subject: string;
		preview?: string | null;
		chips?: readonly InboxRowChip[];
		run?: InboxRowRun | null;
		acts?: readonly InboxRowAct[];
		unread?: boolean;
		/** The open thread. */
		selected?: boolean;
		/** In the selection (the bulk bar's). */
		checked?: boolean;
		/** The keyboard's place in the list. */
		focused?: boolean;
		onopen?: () => void;
		oncheck?: (on: boolean) => void;
		onact?: (id: string) => void;
		/** A right-click, or the ContextMenu key: the caller opens the row's menu. */
		onmenu?: (event: MouseEvent) => void;
		/** Given, the row drags (onto a link zone, a folder): it sets the drag's data. */
		ondragstart?: (event: DragEvent) => void;
	}

	let { id, from, kind, agent = "claude", icon = "bell", tone = "neutral", badge = null, via = null, project = null, time, subject, preview = null, chips = [], run = null, acts = [], unread = false, selected = false, checked = false, focused = false, onopen, oncheck, onact, onmenu, ondragstart }: Props = $props();

	function key(e: KeyboardEvent) {
		if (e.target !== e.currentTarget) return;
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			onopen?.();
		}
	}
</script>

<div
	class={["p-row", "multi", { unread, "is-selected": selected, "is-focus": focused, checked }]}
	role="option"
	tabindex={selected ? 0 : -1}
	aria-selected={selected}
	data-thread={id}
	data-unread={unread || undefined}
	draggable={ondragstart ? "true" : undefined}
	{ondragstart}
	onclick={onopen}
	oncontextmenu={onmenu}
	onkeydown={key}
>
	<span class="p-unread" aria-label={unread ? "Unread" : undefined}></span>
	{#if oncheck}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<span class="check" onclick={(e) => e.stopPropagation()}>
			<Checkbox {checked} label="Select {subject}" onchange={(on) => oncheck?.(on)} />
		</span>
	{/if}
	{#if kind === "agent"}
		<AgentMark {...agentMarkFor(agent)} size="sm" />
	{:else if kind === "person"}
		<Avatar name={from} seed={from} size={24} />
	{:else}
		<span class={["p-avatar", "src", tone === "danger" && "danger"]} aria-hidden="true"><Icon name={icon} class="p-i xs" /></span>
	{/if}
	<div class="p-row-main">
		<div class="p-row-line">
			<span class="p-row-from">{from}</span>
			{#if badge}<span class={["p-badge", badge.tone !== "neutral" && badge.tone]}>{#if badge.icon}<Icon name={badge.icon} class="p-i" />{/if}{badge.label}</span>{/if}
			{#if via}<span class="p-c3 p-sm">{via}</span>{/if}
			{#if project}<span class="p-proj" title={project.name}><span class="p-pdot p-hue{project.hue}" aria-hidden="true"></span>{project.key}</span>{/if}
			<span class="p-row-meta">{time}</span>
		</div>
		<div class="p-row-line"><span class="p-row-title">{subject}</span></div>
		{#if preview}<div class="p-row-line"><span class="p-row-snip p-c3">{preview}</span></div>{/if}
		{#if chips.length || run}
			<div class="p-row-line">
				{#each chips as c, i (i)}<ObjectChip type={c.type} id={c.id} title={c.title} href={c.href} />{/each}
				{#if run}
					<ObjectChip type="run" id="#{run.number}" title={run.machine ?? undefined} href={run.href} />
					{#if run.additions + run.deletions > 0}<span class="p-diffstat"><span class="add">+{run.additions}</span><span class="del">−{run.deletions}</span></span>{/if}
					{#if run.files}<span class="p-c3 p-sm p-num" data-inbox-run-files>{run.files} {run.files === 1 ? "file" : "files"}</span>{/if}
				{/if}
			</div>
		{/if}
		{#if run?.step || run?.progress != null}
			<div class="p-livestep">
				<span class="p-livestep-text">{[run.step, run.machine].filter(Boolean).join(" · ")}</span>
				{#if run.progress != null}<span class="p-progress" role="progressbar" aria-valuenow={run.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Run #{run.number}"><span style="--v:{run.progress}%"></span></span>{/if}
			</div>
		{/if}
		{#if acts.length}
			<div class="p-row-acts">
				{#each acts as a (a.id)}
					<button
						type="button"
						class={["p-btn", "sm", a.primary && "primary"]}
						data-act={a.id}
						onclick={(e) => {
							e.stopPropagation();
							onact?.(a.id);
						}}>{#if a.icon}<Icon name={a.icon} class="p-i" />{/if}{a.label}</button
					>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.p-row {
		cursor: pointer;
	}
	.check {
		display: inline-flex;
		align-self: flex-start;
		margin-top: 3px;
	}
	.src {
		border-radius: var(--r-1);
	}
	.src.danger {
		--c: var(--danger);
	}
	.p-row-snip {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
</style>
