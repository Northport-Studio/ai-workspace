<script lang="ts">
	/*
	 * A goal's page, on the frame of a project's page: its head (the Goal tag, its title, Ask me / Autopilot, Pause or
	 * Resume, its menu, and a line with its state, who set it, its repository and its agent time and cost), the five steps
	 * of its strip, the next bar (what moves it on now), and its tabs. Its menu closes and deletes it with the sidebar's
	 * confirm (`navBulkConfirm`), then goes Home.
	 */
	import { goto } from "$app/navigation";
	import { Button, ConfirmDialog, Icon, IconButton, LinkTabs, Menu, MenuDivider, MenuItem, Segmented, StageTracker } from "@yard/shared/ui";
	import { agentTime, goalCost, type GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { navBulkConfirm } from "#lib/workspace/nav-bulk.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import GoalActivity from "./GoalActivity.svelte";
	import GoalApps from "./GoalApps.svelte";
	import GoalDecisions from "./GoalDecisions.svelte";
	import GoalDesign from "./GoalDesign.svelte";
	import GoalOverview from "./GoalOverview.svelte";
	import GoalStages from "./GoalStages.svelte";
	import { GOAL_STEPS, GOAL_TAB_LABEL, GOAL_TABS, goalHref, goalState, goalStep, iterationLabel, nextBar, setByLine, tabCounts, type GoalTab, type NextAction } from "./goal-page.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		tab: GoalTab;
		/** `/<org>/w/<workspace>`. */
		base: string;
	}

	let { session, goal, tab, base }: Props = $props();

	const canEdit = $derived(session.canEdit && session.workspace?.role !== "viewer");
	const status = $derived(goalState(goal));
	const next = $derived(nextBar(goal));
	const line = $derived(setByLine(goal, (iso) => relativeTime(iso), agentTime, goalCost));
	const paused = $derived(goal.state === "paused");
	/** How many apps the goal's repositories run, once the Apps tab has read them. */
	let appCount = $state<number | null>(null);
	const counts = $derived(tabCounts(goal, appCount));

	let busy = $state<string | null>(null);
	let menuAnchor = $state<HTMLElement | null>(null);
	/** The close or the delete waiting on its confirm. */
	let confirming = $state<"close" | "delete" | null>(null);
	const ask = $derived(confirming ? navBulkConfirm(confirming, "goals", [{ title: goal.title || "Untitled goal" }]) : null);

	async function act(id: string, run: () => Promise<unknown>) {
		if (busy) return;
		busy = id;
		try {
			await run();
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			busy = null;
		}
	}

	const goals = $derived(session.goals!);
	const setAutonomy = (value: string) => act("autonomy", () => goals.update(goal.id, { autonomy: value as "ask" | "autopilot" }));
	const pause = () => act("pause", () => goals.pause(goal.id));
	const resume = () => act("resume", () => goals.resume(goal.id));

	function onnext(id: NextAction) {
		if (id === "resume") return resume();
		if (id === "decide-all") return act("decide-all", () => goals.decideAll(goal.id));
		if (id === "review-apps") return goto(goalHref(base, goal.id, "apps"));
		if (id === "open-screens") return goto(goalHref(base, goal.id, "design"));
		if (id === "keep-design") return act("keep-design", () => goals.keepDesign(goal.id));
		if (id === "merge" && goal.readyToMerge !== null) return act("merge", () => goals.mergeStage(goal.id, goal.readyToMerge!));
		if (id === "retry") return act("retry", () => goals.retry(goal.id));
		if (id === "open-project") {
			const stage = goal.stages.find((s) => (s.state === "building" || s.state === "paused") && s.containerId);
			if (stage?.containerId && stage.containerSlug) session.openContainer(stage.containerId, stage.containerSlug);
		}
	}

	/** goal.md on its board's doc page. */
	const docHref = $derived(goal.docId ? goalHref(base, goal.id, "decisions") : null);
</script>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
	<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-scroll data-goal-page={goal.id} data-goal-phase={goal.phase} data-goal-state={goal.state}>
		<div class="mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-6 pb-3 pt-5 max-sm:gap-3 max-sm:px-4 max-sm:pt-4">
			<header class="flex min-w-0 flex-col gap-1" data-goal-header>
				<div class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
					<div class="flex min-w-0 flex-1 basis-[280px] flex-wrap items-center gap-x-3 gap-y-1">
						<span class="inline-flex h-7 flex-none items-center gap-1.5 rounded-control bg-accent-subtle px-2 text-small font-semibold text-accent-text" data-goal-tag><Icon name="target" size={14} />Goal</span>
						<h1 class="m-0 min-w-0 text-h1 font-bold [overflow-wrap:anywhere] max-sm:text-h2" data-goal-title>{goal.title}</h1>
					</div>
					<div class="flex flex-none flex-wrap items-center gap-2 pt-1">
						{#if canEdit}
							<span data-goal-autonomy={goal.autonomy}>
								<Segmented
									label="How much it decides"
									items={[
										{ value: "ask", label: "Ask me" },
										{ value: "autopilot", label: "Autopilot" },
									]}
									value={goal.autonomy}
									onchange={setAutonomy}
								/>
							</span>
							{#if paused}
								<span data-goal-resume><Button variant="primary" size="sm" loading={busy === "resume"} disabled={!session.runnerOnline} onclick={resume}><Icon name="play" size={16} />Resume</Button></span>
							{:else}
								<span data-goal-pause><Button variant="secondary" size="sm" loading={busy === "pause"} onclick={pause}><Icon name="pause" size={16} />Pause</Button></span>
							{/if}
						{/if}
						<span class="flex flex-none"><IconButton label="More" variant="outline" size={viewport.phone ? 44 : 32} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>
					</div>
				</div>
				<p class="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-fg-muted max-sm:text-small" data-goal-line>
					{#if iterationLabel(goal)}<span class="font-medium text-fg" title={goal.iteration?.detail ?? undefined} data-goal-iteration={goal.iteration?.index}>{iterationLabel(goal)} ·</span>{/if}
					<span
						class={[
							"inline-flex items-center gap-1.5 font-medium",
							status.tone === "warn" ? "text-warn-text" : status.tone === "info" ? "text-info-text" : status.tone === "ok" ? "text-ok-text" : status.tone === "danger" ? "text-danger-text" : "text-fg",
						]}
						data-goal-status={status.label}
					>
						<Icon name={status.icon ?? (status.tone === "warn" ? "alert" : status.tone === "ok" ? "check-circle" : status.tone === "danger" ? "x-circle" : "loader")} size={16} />{status.label}
					</span>
					<span>{line}</span>
				</p>
			</header>
			<div data-goal-step={GOAL_STEPS[goalStep(goal)]}><StageTracker variant="bars" stages={[...GOAL_STEPS]} current={goalStep(goal)} /></div>
			{#if !session.runnerOnline}
				<p class="m-0 rounded-panel border border-line bg-surface px-4 py-3 text-small text-fg-muted">The runner is offline. This is the goal as it was last known; it carries on when the runner is back.</p>
			{/if}
			{#if next}
				<div
					class={[
						"flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border px-4 py-2.5",
						next.tone === "warn" ? "border-warn bg-warn-bg" : next.tone === "ok" ? "border-ok bg-ok-bg" : "border-line bg-surface",
					]}
					data-goal-next={next.actions[0]?.id ?? "info"}
				>
					<span class={["inline-flex flex-none items-center gap-1.5 text-body font-semibold", next.tone === "warn" ? "text-warn-text" : next.tone === "info" ? "text-info-text" : next.tone === "ok" ? "text-ok-text" : "text-fg-muted"]}>
						<Icon name={next.tone === "warn" ? "alert" : next.tone === "info" ? "loader" : next.tone === "ok" ? "check-circle" : "pause"} size={16} />{next.label}
					</span>
					<span class="min-w-[200px] flex-1 text-body text-fg">{next.text}</span>
					{#if next.aside}<span class="flex-none text-small text-fg-muted">{next.aside}</span>{/if}
					{#if canEdit}
						{#each next.actions as action (action.id)}
							<Button variant={action.primary ? "primary" : "secondary"} size="sm" loading={busy === action.id} onclick={() => onnext(action.id)}>{#if action.id === "resume"}<Icon name="play" size={16} />{:else if action.id === "merge"}<Icon name="merge" size={16} />{:else if action.id === "retry"}<Icon name="refresh" size={16} />{/if}{action.label}</Button>
						{/each}
					{/if}
				</div>
			{/if}
		</div>
		<LinkTabs label="Goal" name="goal" current={tab} tabs={GOAL_TABS.map((id) => ({ id, label: GOAL_TAB_LABEL[id], href: goalHref(base, goal.id, id), count: counts[id] }))} phone={viewport.phone} />
		<div class={["mx-auto flex w-full min-w-0 max-w-[1280px] flex-col gap-4 px-6 pt-4 max-sm:px-4", tab === "decisions" ? "pb-8" : "pb-16"]} data-goal-panel={tab}>
			{#if tab === "decisions"}
				<GoalDecisions {session} {goal} {canEdit} />
			{:else if tab === "design"}
				<GoalDesign {session} {goal} {canEdit} />
			{:else if tab === "stages"}
				<GoalStages {session} {goal} {base} {canEdit} />
			{:else if tab === "apps"}
				<GoalApps {session} {goal} {base} {canEdit} oncount={(n) => (appCount = n)} />
			{:else if tab === "activity"}
				<GoalActivity {session} {goal} {base} />
			{:else}
				<GoalOverview {session} {goal} {base} {canEdit} />
			{/if}
		</div>
	</div>
</div>

{#if menuAnchor}
	<Menu anchor={menuAnchor} placement="bottom-end" label="Goal" onclose={() => (menuAnchor = null)}>
		{#if docHref}<MenuItem onselect={() => goto(docHref)}>Open goal.md</MenuItem>{/if}
		<MenuItem onselect={() => goto(goalHref(base, goal.id, "activity"))}>Activity</MenuItem>
		{#if canEdit}
			<MenuDivider />
			<MenuItem onselect={() => (confirming = "close")}>Close goal</MenuItem>
			<MenuItem tone="danger" onselect={() => (confirming = "delete")}>Delete…</MenuItem>
		{/if}
	</Menu>
{/if}

{#if confirming && ask}
	<ConfirmDialog
		title={ask.title}
		body={ask.body}
		confirmLabel={ask.confirmLabel}
		tone="danger"
		busy={busy === confirming}
		onconfirm={() => {
			const id = confirming;
			if (!id) return;
			void act(id, async () => {
				await (id === "close" ? goals.close(goal.id) : goals.delete(goal.id));
				confirming = null;
				session.toast(id === "close" ? "Closed 1 goal" : "Deleted 1 goal");
				await goto(base);
			});
		}}
		oncancel={() => (confirming = null)}
	/>
{/if}
