<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	/** What the block shows of a goal. */
	export interface GoalBlockData {
		title: string;
		/** What it waits for ("Needs your answer", "Ready to merge"), else "Iteration 7", "Paused", "Goal met". */
		status: { label: string; tone: StatusTone };
		autonomy: "ask" | "autopilot";
		/** The iteration it is at; null before the first. */
		iteration?: number | null;
		/** Its projects: all, at work, for you to review, done. */
		projects: { total: number; running: number; review: number; done: number };
		/** Criteria of its projects: met of all. */
		criteria: { met: number; total: number };
		/** Decided of all rows of goal.md; null when it cannot be read. */
		decisions: { decided: number; total: number } | null;
		/** The question the agent waits on, in its words. */
		question: string | null;
		/** Paused: the footer offers Resume instead of Pause. */
		paused: boolean;
		/** Done: neither Pause nor Resume. */
		done?: boolean;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** The goal; null while it is read, or once it is gone. */
		goal: GoalBlockData | null;
		/** The name it was last known by, for while it is read and once it is gone. */
		title?: string;
		/** It is still being read. */
		loading?: boolean;
		/** The person may pause and resume it. */
		canEdit?: boolean;
		/** Pause or Resume is on its way. */
		busy?: boolean;
		onpause?: () => void;
		onresume?: () => void;
		/** "Open the goal": its page. */
		onopen?: () => void;
		/** The "…" in the header: the block's menu, hanging from `anchor`. */
		onmore?: (anchor: HTMLElement) => void;
	}

	let { goal, title = "", loading = false, canEdit = false, busy = false, onpause, onresume, onopen, onmore }: Props = $props();

	const pct = (n: number, of: number) => (of > 0 ? Math.max(0, Math.min(100, (n / of) * 100)) : 0);

	/** The question's first sentence in bold, the rest (the recommendation) after it. */
	const question = $derived.by(() => {
		const text = goal?.question?.trim() ?? "";
		if (!text) return null;
		const end = text.search(/[?.!](\s|$)/);
		return end < 0 || end === text.length - 1 ? { lead: text, rest: "" } : { lead: text.slice(0, end + 1), rest: text.slice(end + 1).trim() };
	});
	const meta = $derived(goal ? [goal.autonomy === "autopilot" ? "Autopilot" : "Ask me", goal.iteration ? `iteration ${goal.iteration}` : null, goal.projects.running ? `${goal.projects.running} at work` : null].filter(Boolean).join(" · ") : "");
	const counts = $derived(goal ? [`${goal.projects.done} of ${goal.projects.total} projects done`, goal.projects.review ? `${goal.projects.review} to review` : null, `${goal.criteria.met} of ${goal.criteria.total} criteria met`, goal.decisions ? `${goal.decisions.decided} of ${goal.decisions.total} decisions` : null].filter(Boolean).join(" · ") : "");
</script>

<!-- A goal on the board: where it stands, what it waits on, and the way to its page. -->
<div class="flex h-full min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface text-fg" data-goal-block data-goal-state={goal ? (goal.paused ? "paused" : goal.status.label) : loading ? "loading" : "gone"}>
	<div class="flex min-w-0 flex-none items-center gap-2 border-b border-line py-2 pl-3 pr-2">
		<Icon name="target" size={16} class="flex-none text-fg-muted" />
		<Tag>Goal</Tag>
		<span class="min-w-0 flex-1 truncate text-body font-semibold" data-goal-title>{goal?.title || title || "Untitled goal"}</span>
		{#if onmore}
			<button type="button" class="grid size-7 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" aria-label="More" title="More" data-nodrag data-goal-more onclick={(event) => onmore(event.currentTarget)}>
				<Icon name="dots" size={16} />
			</button>
		{/if}
	</div>
	{#if goal}
		<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden p-3">
			<div class="flex min-w-0 items-center gap-1.5">
				<Status label={goal.status.label} tone={goal.status.tone} variant="plain" icon={goal.paused ? "pause" : undefined} />
				{#if meta}<span class="min-w-0 truncate text-small text-fg-muted">· {meta}</span>{/if}
			</div>
			<div class="flex h-1.5 w-full flex-none overflow-hidden rounded-full bg-line" role="img" aria-label="{goal.criteria.met} of {goal.criteria.total} criteria met" data-goal-criteria>
				<span class="h-full bg-ok" style:width="{pct(goal.criteria.met, goal.criteria.total)}%"></span>
			</div>
			<span class="text-small text-fg-muted" data-goal-counts>{counts}</span>
			{#if question}
				<div class="flex min-w-0 items-start gap-2 rounded-control bg-warn-bg px-2.5 py-2 text-warn-text" data-goal-question>
					<Icon name="question" size={14} class="mt-[3px] flex-none" />
					<span class="min-w-0 break-words text-small text-fg"><b class="font-semibold">{question.lead}</b>{question.rest ? ` ${question.rest}` : ""}</span>
				</div>
			{/if}
		</div>
		<div class="flex min-w-0 flex-none items-center gap-2 border-t border-line px-3 py-2" data-nodrag data-goal-footer>
			{#if canEdit && !goal.done}
				{#if goal.paused}
					<span class="flex-none" data-goal-resume><Button size="sm" disabled={busy} loading={busy} onclick={() => onresume?.()} class="gap-1.5">{#if !busy}<Icon name="play" size={14} />{/if}Resume</Button></span>
				{:else}
					<span class="flex-none" data-goal-pause><Button size="sm" disabled={busy} loading={busy} onclick={() => onpause?.()} class="gap-1.5">{#if !busy}<Icon name="pause" size={14} />{/if}Pause</Button></span>
				{/if}
			{/if}
			<span class="min-w-0 flex-1"></span>
			<span class="flex-none" data-goal-open><Button variant="primary" size="sm" onclick={() => onopen?.()}>Open the goal</Button></span>
		</div>
	{:else if loading}
		<div class="flex flex-col gap-2 p-3" aria-busy="true" data-goal-loading>
			<Skeleton width="60%" /><Skeleton width="100%" /><Skeleton width="45%" />
		</div>
	{:else}
		<div class="flex flex-col gap-1 p-3" data-goal-gone>
			<span class="text-body font-semibold text-fg-muted">This goal is gone</span>
			<span class="text-small text-fg-muted">It was deleted, or it is in another workspace. Delete the block to take it off the board.</span>
		</div>
	{/if}
</div>
