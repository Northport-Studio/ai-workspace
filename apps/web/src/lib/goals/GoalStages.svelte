<script lang="ts">
	/*
	 * A goal's Stages: its health with the agent's written update, how far it is toward the goal (criteria met, the done
	 * stages green and the one being built blue), and a card per stage. A done stage is a checkpoint (its tag and commit)
	 * you can run, leave feedback on, or roll back to; the stage being built is an ordinary project under Work, with its
	 * branch and preview. A criterion a note in the chat added is marked New.
	 */
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Icon, Modal, TextArea } from "@yard/shared/ui";
	import type { GoalDto, GoalStageDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { liveStages, stageOf, stageState } from "./goal-page.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		/** `/<org>/w/<workspace>`. */
		base?: string;
		canEdit: boolean;
	}

	let { session, goal, canEdit }: Props = $props();

	const stages = $derived(liveStages(goal));
	const rolledBack = $derived(goal.stages.filter((s) => s.state === "rolled-back"));
	const at = $derived(stageOf(goal));
	const HEALTH = { "on-track": { label: "On track", class: "border-ok bg-ok-bg text-ok-text", icon: "check-circle" }, "at-risk": { label: "At risk", class: "border-warn bg-warn-bg text-warn-text", icon: "alert" }, "off-track": { label: "Off track", class: "border-danger bg-danger-bg text-danger-text", icon: "x-circle" } } as const;
	const total = $derived(Math.max(1, goal.criteria.total));
	/** The bar: each stage's share of the criteria, done ones green, the one being built blue. */
	const segments = $derived(stages.map((s) => ({ id: s.id, width: (s.criteria.length / total) * 100, fill: s.state === "done" ? "bg-ok" : s.state === "building" || s.state === "paused" ? "bg-info" : "bg-line" })));

	let folded = $state<Record<string, boolean>>({});
	const isFolded = (s: GoalStageDto) => folded[s.id] ?? (s.state === "done" ? false : s.state === "planned");
	let busy = $state<string | null>(null);
	let feedbackFor = $state<GoalStageDto | null>(null);
	let feedbackText = $state("");
	let rollbackTo = $state<GoalStageDto | null>(null);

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
	const run = (s: GoalStageDto) =>
		act(`run:${s.index}`, async () => {
			const made = await goals.runStage(goal.id, s.index);
			session.openContainer(made.containerId, made.slug);
		});
	const sendFeedback = () =>
		act("feedback", async () => {
			const s = feedbackFor!;
			await goals.stageFeedback(goal.id, s.index, feedbackText);
			feedbackFor = null;
			feedbackText = "";
			session.toast("Sent to the goal agent: it plans around it.");
		});
	const time = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
</script>

<div class="flex min-w-0 flex-col gap-4" data-goal-stages>
	{#if goal.health}
		{@const h = HEALTH[goal.health]}
		<div class="flex items-start gap-3 rounded-panel border border-line bg-surface px-4 py-3" data-goal-health={goal.health}>
			<span class={["inline-flex flex-none items-center gap-1.5 rounded-control border px-2 py-0.5 text-small font-semibold", h.class]}><Icon name={h.icon} size={14} />{h.label}</span>
			<p class="m-0 min-w-0 flex-1 text-body"><span class="font-semibold">Update, {goal.healthAt && relativeTime(goal.healthAt)}.</span> {goal.healthText}</p>
		</div>
	{/if}

	{#if stages.length}
		<div class="flex flex-col gap-2" data-goal-toward>
			<p class="m-0 text-body"><span class="font-semibold">Toward the goal</span> <span class="text-fg-muted">{goal.criteria.met} of {goal.criteria.total} goal criteria met{at ? ` · stage ${at.n} of ${at.of}` : ""}</span></p>
			<div class="flex h-2 overflow-hidden rounded-control bg-line">
				{#each segments as seg (seg.id)}<span class={seg.fill} style="width:{seg.width}%"></span>{/each}
			</div>
		</div>

		{#each stages as stage (stage.id)}
			{@const st = stageState(stage, stages)}
			{@const open = !isFolded(stage)}
			<section class="flex flex-col rounded-panel border border-line bg-surface" data-goal-stage={stage.index} data-goal-stage-state={stage.state}>
				<button type="button" class="flex min-h-12 items-center gap-3 border-none bg-transparent px-4 py-2 text-left text-fg" aria-expanded={open} onclick={() => (folded = { ...folded, [stage.id]: open })}>
					<Icon name={open ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-fg-muted" />
					<span class="grid size-6 flex-none place-items-center rounded-full border border-line text-small font-semibold">{stage.index}</span>
					<span class="min-w-0 flex-1 truncate text-body font-semibold">{stage.title} <span class="font-normal text-fg-muted">{stage.criteriaDone}/{stage.criteria.length} criteria</span></span>
					<span class={["inline-flex flex-none items-center gap-1.5 text-small font-medium", st.tone === "ok" ? "text-ok-text" : st.tone === "info" ? "text-info-text" : "text-fg-muted"]}>
						<Icon name={st.tone === "ok" ? "check-circle" : stage.state === "building" ? "loader" : stage.state === "paused" ? "pause" : "clock"} size={14} />{st.label}
					</span>
				</button>
				{#if open}
					<div class="flex flex-col gap-2 border-t border-line px-4 py-3">
						{#if stage.state !== "done"}
							<ul class="m-0 flex list-none flex-col gap-1 p-0">
								{#each stage.criteria as c, i (c.text)}
									{@const done = i < stage.criteriaDone}
									<li class={["flex items-start gap-2 rounded-control px-2 py-1.5", c.addedAt && "bg-accent-subtle"]} data-goal-criterion={c.addedAt ? "new" : done ? "done" : "open"}>
										<Icon name={done ? "check-circle" : "circle"} size={18} class={`mt-0.5 flex-none ${done ? "text-ok-text" : "text-fg-muted"}`} />
										<span class="flex min-w-0 flex-1 flex-col">
											<span class="text-body">{c.text}</span>
											{#if c.addedAt}<span class="text-small text-fg-muted">{c.note ?? "Added from your note"} at {time(c.addedAt)}</span>{/if}
										</span>
										{#if c.addedAt}<span class="flex-none text-small font-medium text-accent-text">New</span>{/if}
									</li>
								{/each}
							</ul>
						{:else}
							<p class="m-0 text-small text-fg-muted">{stage.criteria.length} of {stage.criteria.length} criteria met{stage.doneAt ? `, ${relativeTime(stage.doneAt)}` : ""}.</p>
						{/if}
						<div class="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-small text-fg-muted">
							{#if stage.state === "done"}
								<Icon name="branch" size={14} />
								<span class="font-mono text-fg">{stage.tag ?? "untagged"}</span>
								{#if stage.commit}<span class="font-mono">· {stage.commit.slice(0, 7)}</span>{/if}
								<span>merged into main{stage.doneAt ? `, ${relativeTime(stage.doneAt)}` : ""}</span>
								<span class="flex-1"></span>
								{#if canEdit}
									<Button variant="secondary" size="sm" loading={busy === `run:${stage.index}`} onclick={() => run(stage)}><Icon name="play" size={14} />Run this stage</Button>
									<Button variant="secondary" size="sm" onclick={() => (feedbackFor = stage)}><Icon name="comment" size={14} />Feedback</Button>
									<Button variant="ghost" size="sm" onclick={() => (rollbackTo = stage)}><Icon name="undo" size={14} />Roll back…</Button>
								{/if}
							{:else if stage.containerSlug}
								<Icon name="layers" size={14} />
								<span>Project <a class="text-accent-text underline underline-offset-2" href={session.containerHref(stage.containerSlug)}>{stage.containerTitle ?? stage.containerSlug}</a></span>
								{#if stage.branch}<span>branch <span class="font-mono text-fg">{stage.branch}</span></span>{/if}
								{#if stage.state === "paused"}<span>· paused after step {stage.pausedAtStep ?? 0}, its preview keeps running</span>{/if}
								<span class="flex-1"></span>
								{#if goal.readyToMerge === stage.index}
									<span class="inline-flex items-center gap-1.5 font-medium text-warn-text" data-goal-stage-ready><Icon name="merge" size={14} />Ready to merge</span>
									{#if canEdit}<Button variant="primary" size="sm" loading={busy === `merge:${stage.index}`} onclick={() => act(`merge:${stage.index}`, () => goals.mergeStage(goal.id, stage.index))}><Icon name="merge" size={14} />Merge</Button>{/if}
								{/if}
								<Button variant="secondary" size="sm" href={session.containerHref(stage.containerSlug)}><Icon name="external" size={14} />Open preview</Button>
								{#if canEdit}<Button variant="ghost" size="sm" onclick={() => (feedbackFor = stage)}><Icon name="comment" size={14} />Feedback</Button>{/if}
							{:else}
								<span>Starts after the stage before it.</span>
							{/if}
						</div>
					</div>
				{/if}
			</section>
		{/each}
		{#if rolledBack.length}
			<p class="m-0 text-small text-fg-muted">Rolled back: {rolledBack.map((s) => `${s.index} · ${s.title}`).join(", ")}. Their projects and branches are kept.</p>
		{/if}
	{:else}
		<p class="m-0 rounded-panel border border-line bg-surface px-4 py-3 text-body text-fg-muted" data-goal-stages-empty>The goal agent plans the stages once enough is decided. Each stage is a project under Work that ends on a checkpoint you can run.</p>
	{/if}
</div>

{#if feedbackFor}
	<Modal width={520} label="Feedback on a stage" onclose={() => (feedbackFor = null)}>
		<DialogHeader title={`Feedback on stage ${feedbackFor.index}: ${feedbackFor.title}`} description="It goes to the goal agent, which plans around it." />
		<DialogBody><TextArea value={feedbackText} rows={4} placeholder="What works, what doesn't, what should change" oninput={(v) => (feedbackText = v)} /></DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (feedbackFor = null)}>Cancel</Button>
			<Button variant="primary" loading={busy === "feedback"} disabled={!feedbackText.trim()} onclick={sendFeedback}>Send</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if rollbackTo}
	<ConfirmDialog
		title={`Roll back to stage ${rollbackTo.index}?`}
		body={`The stages after “${rollbackTo.title}” are marked rolled back; their projects and branches stay as they are. The goal agent plans the next stage again from ${rollbackTo.tag ?? "this checkpoint"}. Nothing on main is rewritten.`}
		confirmLabel="Roll back"
		tone="danger"
		busy={busy === "rollback"}
		onconfirm={() =>
			act("rollback", async () => {
				await goals.rollback(goal.id, rollbackTo!.index);
				rollbackTo = null;
			})}
		oncancel={() => (rollbackTo = null)}
	/>
{/if}
