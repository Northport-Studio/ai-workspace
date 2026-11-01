<script lang="ts">
	/*
	 * A goal's Settings: what it was given (dropped on it, each with how it is kept), its repositories with their base
	 * branches, how it runs (review cap, concurrency, crew rules, autonomy, what it always asks), its latest runs, and the
	 * goal's apps with the changes proposed for them.
	 */
	import { contextEntityOf } from "@yard/shared/contract";
	import { Banner, Button, Checkbox, DropZone, EmptyState, GoalAlwaysAsk, Icon, Picker, ResourceRow, Segmented, SettingRow, workRefOfItem, type DragItem } from "@yard/shared/ui";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/chat/panel-env.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { entityOfRef } from "#lib/workspace/draft.svelte.ts";
	import GoalApps from "./GoalApps.svelte";
	import { agentTime, goalCost, goalState, ITERATION_OUTCOME, ITERATION_REASON, iterationLabel, setByLine, type GoalDto } from "./goal-page.ts";
	import { GoalSettingsState, KEPT_WORDS, reposNote } from "./goal-settings.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		base: string;
		canEdit: boolean;
	}

	let { session, goal, base, canEdit }: Props = $props();

	const CAPS = [3, 5, 8, 12, 20, 50].map((n) => ({ value: String(n), label: String(n) }));
	const RUNS = [1, 2, 3, 5, 8, 12].map((n) => ({ value: String(n), label: String(n) }));
	// svelte-ignore state_referenced_locally
	const repos = new GoalSettingsState(session, () => goal);
	repos.follow();

	const state = $derived(goalState(goal));
	const line = $derived(setByLine(goal, (iso) => relativeTime(iso), agentTime, goalCost));

	const save = (body: Parameters<typeof repos.save>[0]) => repos.save(body);

	function dropContext(items: DragItem[]) {
		const given = items.flatMap((item) => {
			const ref = workRefOfItem(item);
			const entity = ref ? entityOfRef(ref) : null;
			return entity ? [contextEntityOf(entity)] : [];
		});
		if (!given.length) return session.toast("Only things of this workspace can be given to a goal.", "error");
		const known = new Set(goal.context.map((row) => `${row.ref.kind}:${row.ref.id}`));
		const fresh = given.filter((ref) => !known.has(`${ref.kind}:${ref.id}`));
		if (fresh.length) void save({ context: [...goal.context, ...fresh.map((ref) => ({ ref, keptAs: "live" as const }))] });
	}
	const options = (values: { value: string; label: string }[], current: number) => (values.some((option) => option.value === String(current)) ? values : [...values, { value: String(current), label: String(current) }].sort((a, b) => Number(a.value) - Number(b.value)));
</script>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-scroll data-goal-settings>
	<div class="grid min-w-0 grid-cols-2 items-start gap-x-4 gap-y-5 p-4 max-lg:grid-cols-1 max-sm:p-3">
		<div class="flex min-w-0 flex-col gap-5">
			<section class="flex min-w-0 flex-col gap-2" data-goal-context={goal.context.length}>
				<h2 class="m-0 text-body font-semibold text-fg">Context</h2>
				{#if goal.context.length}
					<ul class="m-0 flex min-w-0 list-none flex-col rounded-panel border border-line bg-surface p-0">
						{#each goal.context as row, index (`${row.ref.kind}:${row.ref.id}`)}
							<li class="min-w-0 border-b border-line last:border-b-0">
								<ResourceRow ref={row.ref} label={row.ref.label ?? row.ref.id}>
									{#snippet trailing()}
										<span class="text-small text-fg-muted">{KEPT_WORDS[row.keptAs]}</span>
										{#if canEdit}<button type="button" class="ml-2 h-6 cursor-pointer border-none bg-transparent p-0 text-small text-fg-muted underline hover:text-fg" data-goal-context-remove onclick={() => void save({ context: goal.context.filter((_, at) => at !== index) })}>Remove</button>{/if}
									{/snippet}
								</ResourceRow>
							</li>
						{/each}
					</ul>
				{/if}
				{#if canEdit}
					<DropZone label="Drop to give this to the goal" hint="Drag anything here, or mention it in the goal doc" ondropitems={dropContext} />
				{:else if !goal.context.length}
					<EmptyState>Nothing was given to this goal.</EmptyState>
				{/if}
			</section>

			<section class="flex min-w-0 flex-col gap-2" data-goal-how>
				<h2 class="m-0 text-body font-semibold text-fg">How it runs</h2>
				<div class="flex min-w-0 flex-col gap-2">
					<SettingRow label="Pause new work at this many items to review">
						<span data-goal-review-cap={goal.reviewCap}><Picker label="Review cap" width={120} placement="bottom-end" value={String(goal.reviewCap)} items={options(CAPS, goal.reviewCap)} onchange={(value) => canEdit && void save({ reviewCap: Number(value) })} /></span>
					</SettingRow>
					<SettingRow label="Projects at the same time">
						<span data-goal-concurrency={goal.concurrency}><Picker label="Projects at the same time" width={120} placement="bottom-end" value={String(goal.concurrency)} items={options(RUNS, goal.concurrency)} onchange={(value) => canEdit && void save({ concurrency: Number(value) })} /></span>
					</SettingRow>
					<SettingRow label="Crew rules">
						<span data-goal-crew><Button variant="secondary" size="sm" onclick={() => void openSettings("agents")}>This workspace's</Button></span>
					</SettingRow>
					<SettingRow label="How much it decides" description={goal.autonomy === "autopilot" ? "It decides and writes each assumption down." : "Every open decision waits for you."}>
						<span data-goal-autonomy={goal.autonomy}><Segmented label="How much it decides" items={[{ value: "ask", label: "Ask me" }, { value: "autopilot", label: "Autopilot" }]} value={goal.autonomy} onchange={(value) => canEdit && void save({ autonomy: value as "ask" | "autopilot" })} /></span>
					</SettingRow>
				</div>
				<div class="min-w-0 rounded-panel border border-line bg-surface p-2.5" data-goal-always-ask>
					<GoalAlwaysAsk items={goal.alwaysAsk} disabled={!canEdit} onchange={(items) => void save({ alwaysAsk: items })} />
				</div>
			</section>

			<section class="flex min-w-0 flex-col gap-2" data-goal-status={state.label}>
				<h2 class="m-0 text-body font-semibold text-fg">How it is going</h2>
				<div class="flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface p-3 text-small" data-goal-line>
					<p class="m-0 text-fg">{iterationLabel(goal) ? `${iterationLabel(goal)} · ` : ""}{state.label}{goal.projects.total ? ` · ${goal.projects.done} of ${goal.projects.total} projects done` : ""}{goal.healthText ? ` · ${goal.healthText}` : ""}</p>
					<p class="m-0 text-fg-muted">{line}</p>
					{#if goal.lastCheck}<p class="m-0 text-fg-muted" data-goal-last-check>Last checked{#if goal.lastCheck.branch} on <code class="font-mono">{goal.lastCheck.branch}</code>{/if}: <code class="font-mono">{goal.lastCheck.command}</code> {goal.lastCheck.ok ? "passed" : "failed"}, {relativeTime(goal.lastCheck.at)}</p>{/if}
					{#if goal.iterations.length}
						<ul class="m-0 flex list-none flex-col gap-1 border-t border-line p-0 pt-2">
							{#each goal.iterations.slice(0, 6) as it (it.id)}
								<li class="min-w-0 text-fg-muted" data-goal-iteration-row={it.index} data-goal-iteration-outcome={it.running ? "running" : it.outcome}><span class="font-medium text-fg">{it.index}</span> · {it.detail ?? ITERATION_REASON[it.reason]} · {it.running ? "Running" : it.outcome ? ITERATION_OUTCOME[it.outcome] : "Ended"} · {relativeTime(it.startedAt)}</li>
							{/each}
						</ul>
					{/if}
				</div>
			</section>
		</div>

		<div class="flex min-w-0 flex-col gap-5">
			<section class="flex min-w-0 flex-col gap-2" data-goal-repos>
				<h2 class="m-0 text-body font-semibold text-fg">Repositories and base branches</h2>
				{#if repos.error}<Banner tone="red">{repos.error}</Banner>{/if}
				{#if repos.rows.length}
					<ul class="m-0 flex min-w-0 list-none flex-col rounded-panel border border-line bg-surface p-0">
						{#each repos.rows as row (row.repoId)}
							<li class="flex min-h-12 min-w-0 items-center gap-3 border-b border-line px-3 py-2 last:border-b-0" data-goal-repo={row.slug}>
								<Checkbox label={row.slug} checked={row.on} disabled={!canEdit} onchange={(on) => void repos.toggle(row.repoId, on)} />
								<span class="min-w-0 flex-1 truncate font-mono text-small">{row.slug}</span>
								{#if row.on}
									<Picker items={repos.branchItems(row.repoId, row.branch)} value={row.branch ?? ""} label="Base branch" search width={260} placement="bottom-end" onchange={(value) => void repos.pick(row.repoId, value)}>
										{#snippet trigger({ toggle })}
											<button type="button" class="inline-flex h-8 min-w-0 max-w-[220px] items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2 text-small text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:h-11" disabled={!canEdit} data-goal-branch={row.branch ?? ""} onclick={() => { void repos.loadBranches(row.repoId); toggle(); }}>
												<Icon name="branch" size={14} class="flex-none" /><span class="min-w-0 truncate font-mono">{row.branch ?? "Its default"}</span><Icon name="chevron-down" size={14} class="flex-none" />
											</button>
										{/snippet}
									</Picker>
								{/if}
							</li>
						{/each}
					</ul>
					<p class="m-0 text-small text-fg-muted">{reposNote}</p>
				{:else if repos.loaded}
					<EmptyState>No repositories in this workspace yet. <a class="text-accent-text underline" href="{base}/repos">Manage repositories</a></EmptyState>
				{/if}
			</section>
			<section class="flex min-w-0 flex-col gap-2">
				<h2 class="m-0 text-body font-semibold text-fg">Apps</h2>
				<GoalApps {session} {goal} {base} {canEdit} />
			</section>
		</div>
	</div>
</div>
